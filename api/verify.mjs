// /api/verify — member verification and restore (RestoreCord-style).
//   GET  ?action=start        → Discord OAuth with scopes identify + guilds.join
//   GET  /api/verify/callback → saves the member's encrypted tokens, adds them to the Kubo server
//                               and gives the verified role
//   POST (from the Kubo bot)  → stats | forget | pull: add saved members to a server the bot is in
// The bot authenticates with its own bot token, which must equal DISCORD_BOT_TOKEN here, so the
// bot and this site share one Discord application. Tokens are encrypted with a key derived from
// SESSION_SECRET (rotating SESSION_SECRET makes saved tokens unreadable).
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import { rpc } from '../server/database.mjs';
import { appOrigin, signingKey, cookie, safeEqual, json, redirect } from '../server/http.mjs';
import { signedCookie, readSignedCookie } from './auth.mjs';

const DISCORD = 'https://discord.com';
const API = DISCORD + '/api/v10';
const COOKIE = '__Host-kubo-verify';
const COOKIE_AGE = 600;
const SNOWFLAKE = /^\d{17,22}$/;
const PAGE_MAX = 10;

function configuration() {
  const { DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, DISCORD_BOT_TOKEN, VERIFY_ROLE_ID } = process.env;
  // The Kubo server: VERIFY_GUILD_ID, or else the first ID in DISCORD_GUILD_IDS.
  const VERIFY_GUILD_ID = process.env.VERIFY_GUILD_ID || (process.env.DISCORD_GUILD_IDS || '').split(/[\s,]+/).find(Boolean);
  const origin = appOrigin();
  const key = signingKey();
  if (!origin || !key || !DISCORD_CLIENT_SECRET || !SNOWFLAKE.test(DISCORD_CLIENT_ID || '')) return null;
  return {
    origin, key, clientId: DISCORD_CLIENT_ID, clientSecret: DISCORD_CLIENT_SECRET,
    redirectUri: origin + '/api/verify/callback',
    botToken: DISCORD_BOT_TOKEN || null,
    guildId: SNOWFLAKE.test(VERIFY_GUILD_ID || '') ? VERIFY_GUILD_ID : null,
    roleId: SNOWFLAKE.test(VERIFY_ROLE_ID || '') ? VERIFY_ROLE_ID : null,
    secret: createHmac('sha256', key).update('kubo-restore-v1').digest()
  };
}

// ---------- token encryption (AES-256-GCM) ----------
export function seal(text, secret) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', secret, iv);
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
}

export function open(sealed, secret) {
  const [version, iv, tag, data] = String(sealed).split('.');
  if (version !== 'v1') throw new Error('Unknown token format.');
  const decipher = createDecipheriv('aes-256-gcm', secret, Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
}

// ---------- Discord calls ----------
async function discord(path, { method = 'GET', token, body, form } = {}) {
  const headers = { 'User-Agent': 'KuboArchive (https://www.kuboarchive.xyz, 1.0)' };
  if (token) headers.Authorization = token;
  let payload;
  if (form) payload = new URLSearchParams(form);
  else if (body) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const response = await fetch(API + path, { method, headers, body: payload, redirect: 'error', signal: AbortSignal.timeout(8000) });
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  return { status: response.status, data };
}

function tokenRecord(token, user) {
  return {
    discord_id: user.id,
    username: user.username || 'unknown',
    refresh_token: token.refresh_token,
    access_token: token.access_token,
    access_expires: new Date(Date.now() + (Number(token.expires_in) || 604800) * 1000).toISOString()
  };
}

function sealRecord(record, secret) {
  return { ...record, refresh_token: seal(record.refresh_token, secret), access_token: seal(record.access_token, secret) };
}

async function addToGuild(config, guildId, userId, accessToken, roles) {
  const added = await discord(`/guilds/${guildId}/members/${userId}`, {
    method: 'PUT', token: 'Bot ' + config.botToken, body: { access_token: accessToken, ...(roles.length ? { roles } : {}) }
  });
  if (added.status === 204) {  // already a member: Discord ignores `roles`, so add them one by one
    for (const role of roles) {
      await discord(`/guilds/${guildId}/members/${userId}/roles/${role}`, { method: 'PUT', token: 'Bot ' + config.botToken });
    }
  }
  return added;
}

// ---------- verification flow ----------
function page(result) {
  return '/verify/?result=' + result;
}

function start(config) {
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  const authorize = new URL('/oauth2/authorize', DISCORD);
  authorize.search = new URLSearchParams({
    client_id: config.clientId,
    response_type: 'code',
    redirect_uri: config.redirectUri,
    scope: 'identify guilds.join',
    state,
    prompt: 'consent',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256'
  });
  return redirect(authorize.href, [signedCookie(COOKIE, { state, verifier }, COOKIE_AGE, config.key)]);
}

async function callback(request, url, config) {
  const original = readSignedCookie(request, COOKIE, config.key);
  const clear = cookie(COOKIE, '', 0);
  if (!original || !safeEqual(original.state, url.searchParams.get('state') || '')) return redirect(page('invalid'), [clear]);
  if (url.searchParams.has('error')) return redirect(page('cancelled'), [clear]);
  const code = url.searchParams.get('code');
  if (!code || code.length > 1024) return redirect(page('invalid'), [clear]);
  try {
    const exchange = await discord('/oauth2/token', { method: 'POST', form: {
      grant_type: 'authorization_code', client_id: config.clientId, client_secret: config.clientSecret,
      code, redirect_uri: config.redirectUri, code_verifier: original.verifier } });
    const token = exchange.data;
    if (exchange.status !== 200 || !token?.access_token || !token?.refresh_token) throw new Error('exchange');
    if (!String(token.scope || '').split(' ').includes('guilds.join')) return redirect(page('scope'), [clear]);
    const me = await discord('/users/@me', { token: 'Bearer ' + token.access_token });
    if (me.status !== 200 || !SNOWFLAKE.test(me.data?.id || '')) throw new Error('profile');
    await rpc('kubo_restore_save', { args: sealRecord(tokenRecord(token, me.data), config.secret) });

    let result = 'ok';
    if (config.botToken && config.guildId) {
      const joined = await addToGuild(config, config.guildId, me.data.id, token.access_token, config.roleId ? [config.roleId] : []);
      if (![201, 204].includes(joined.status)) {
        console.error('Verify: could not add member to the server', joined.status, joined.data?.code);
        result = 'saved';
      }
    }
    return redirect(page(result), [clear]);
  } catch (error) {
    console.error('Verify failed', error.message);
    return redirect(page(error.status === 503 ? 'database' : 'failed'), [clear]);
  }
}

// ---------- bot API ----------
async function fresh(row, config) {
  let access = open(row.access_token, config.secret);
  if (new Date(row.access_expires).getTime() - Date.now() > 120000) return { access };
  const refreshed = await discord('/oauth2/token', { method: 'POST', form: {
    grant_type: 'refresh_token', client_id: config.clientId, client_secret: config.clientSecret,
    refresh_token: open(row.refresh_token, config.secret) } });
  if (refreshed.status === 400 || refreshed.status === 401) return { revoked: true };  // app removed or token dead
  if (refreshed.status !== 200 || !refreshed.data?.access_token) return { retry: refreshed.status === 429 };
  await rpc('kubo_restore_save', { args: sealRecord(tokenRecord(refreshed.data, { id: row.discord_id, username: row.username }), config.secret) });
  return { access: refreshed.data.access_token };
}

async function pull(body, config) {
  const guildId = String(body.guild_id || '');
  const roles = (Array.isArray(body.role_ids) ? body.role_ids : []).map(String).filter(id => SNOWFLAKE.test(id)).slice(0, 5);
  const after = body.after == null ? null : String(body.after);
  if (!SNOWFLAKE.test(guildId) || (after !== null && !SNOWFLAKE.test(after))) return json({ error: 'Invalid guild or cursor.' }, 400);
  const size = Math.min(Math.max(Number(body.size) || 5, 1), PAGE_MAX);
  const rows = await rpc('kubo_restore_page', { after_id: after, page_size: size });
  const out = { added: 0, already: 0, revoked: 0, failed: 0, next: after, done: false };

  for (const row of rows) {
    let state;
    try {
      state = await fresh(row, config);
    } catch {
      state = { failed: true };
    }
    if (state.retry) return json({ ...out, retry_after: 5 });
    if (state.revoked) {
      await rpc('kubo_restore_forget', { member: row.discord_id });
      out.revoked++;
    } else if (state.failed) {
      out.failed++;
    } else {
      const joined = await addToGuild(config, guildId, row.discord_id, state.access, roles);
      if (joined.status === 429) return json({ ...out, retry_after: Math.ceil(Number(joined.data?.retry_after) || 5) });
      if (joined.status === 403 || joined.status === 404) {
        return json({ ...out, error: 'The bot cannot add members to that server. Make sure it is there with Create Invite and Manage Roles, and that the site and bot use the same Discord application.' }, 400);
      }
      if (joined.status === 201) out.added++;
      else if (joined.status === 204) out.already++;
      else if (joined.status === 401 || joined.data?.code === 50025) {  // access token no longer valid
        await rpc('kubo_restore_forget', { member: row.discord_id });
        out.revoked++;
      } else out.failed++;
    }
    out.next = row.discord_id;
  }
  out.done = rows.length < size;
  return json(out);
}

async function botApi(request, config) {
  const auth = request.headers.get('authorization') || '';
  if (!config.botToken || !safeEqual(auth, 'Bot ' + config.botToken)) return json({ error: 'Unauthorized.' }, 401);
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON.' }, 400);
  }
  try {
    if (body.action === 'stats') return json(await rpc('kubo_restore_stats', {}));
    if (body.action === 'forget') {
      if (!SNOWFLAKE.test(String(body.discord_id || ''))) return json({ error: 'Invalid user.' }, 400);
      return json({ removed: await rpc('kubo_restore_forget', { member: String(body.discord_id) }) });
    }
    if (body.action === 'pull') return await pull(body, config);
    return json({ error: 'Unknown action.' }, 400);
  } catch (error) {
    console.error('Restore API failed', error.message);
    return json({ error: error.status === 503 ? 'Database unavailable.' : 'Restore failed.' }, error.status || 500);
  }
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const config = configuration();
    if (request.method === 'POST') {
      if (!config) return json({ error: 'Verification is not configured.' }, 503);
      return botApi(request, config);
    }
    if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405, { Allow: 'GET, POST' });
    if (!config) return redirect(page('setup'));
    if (url.origin !== config.origin) return redirect(config.origin + '/api/verify?action=start');
    if (url.searchParams.get('action') === 'start') return start(config);
    return callback(request, url, config);
  }
};
