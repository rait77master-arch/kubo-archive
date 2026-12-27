// /api/verify — member restore (RestoreCord-style) for the Kubo bot.
//   GET                      → starts the normal site sign-in, which verifies the member (back to /verify)
//   POST (from the Kubo bot) → stats | forget | pull | status | sweep
// The bot authenticates with its own bot token, which must equal DISCORD_BOT_TOKEN here, so the
// bot and this site share one Discord application. Tokens are encrypted with a key derived from
// SESSION_SECRET (rotating SESSION_SECRET makes saved tokens unreadable).
import { rpc } from '../server/database.mjs';
import { appOrigin, signingKey, safeEqual, json, redirect } from '../server/http.mjs';
import { SNOWFLAKE, restoreSettings, open, discord, tokenRecord, sealRecord, addToGuild } from '../server/restore.mjs';

export { seal, open } from '../server/restore.mjs';

const PAGE_MAX = 10;
// Unknown Guild / Missing Access: the bot is not in that server, nothing else can succeed.
const GUILD_FATAL = new Set([10004, 50001]);
// Missing Permissions on the first person means Create Invite / Manage Roles is missing.
// The same code later is one member (banned, role above the bot, full server list).
const FIRST_FATAL = new Set([50013]);

export function configuration() {
  const { DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET } = process.env;
  const origin = appOrigin();
  const key = signingKey();
  if (!origin || !key || !DISCORD_CLIENT_SECRET || !SNOWFLAKE.test(DISCORD_CLIENT_ID || '')) return null;
  return { origin, key, clientId: DISCORD_CLIENT_ID, clientSecret: DISCORD_CLIENT_SECRET,
    ...restoreSettings(key) };
}

// ---------- bot API ----------
async function fresh(row, config) {
  const access = open(row.access_token, config.secret);
  if (new Date(row.access_expires).getTime() - Date.now() > 120000) return { access };
  const refreshed = await discord('/oauth2/token', { method: 'POST', form: {
    grant_type: 'refresh_token', client_id: config.clientId, client_secret: config.clientSecret,
    refresh_token: open(row.refresh_token, config.secret) } });
  if (refreshed.status === 400 || refreshed.status === 401) return { revoked: true };  // app removed or token dead
  if (refreshed.status !== 200 || !refreshed.data?.access_token) return { retry: refreshed.status === 429 };
  await rpc('kubo_restore_save', { args: sealRecord(tokenRecord(refreshed.data, { id: row.discord_id, username: row.username }), config.secret) });
  return { access: refreshed.data.access_token };
}

// Ask Discord if this person still authorizes the app. Access tokens can look valid for days after
// the app is removed, so this always calls Discord instead of trusting the stored expiry.
async function probe(row, config) {
  let access;
  try {
    access = open(row.access_token, config.secret);
  } catch {
    return { revoked: true };
  }
  const me = await discord('/users/@me', { token: 'Bearer ' + access });
  if (me.status === 200) return { ok: true };
  if (me.status === 429) return { retry: true };
  if (me.status !== 401) return { unknown: true };
  const state = await fresh({ ...row, access_expires: new Date(0).toISOString() }, config);
  if (state.access) return { ok: true };
  if (state.revoked) return { revoked: true };
  if (state.retry) return { retry: true };
  return { unknown: true };
}

async function findRow(discordId) {
  const before = (BigInt(discordId) - 1n).toString();
  const rows = await rpc('kubo_restore_page', { after_id: before, page_size: 1 });
  const row = Array.isArray(rows) ? rows[0] : null;
  if (!row || String(row.discord_id) !== String(discordId)) return null;
  return row;
}

async function status(body, config) {
  const id = String(body.discord_id || '');
  if (!SNOWFLAKE.test(id)) return json({ error: 'Invalid user.' }, 400);
  const row = await findRow(id);
  if (!row) return json({ verified: false });
  const state = await probe(row, config);
  if (state.retry) return json({ verified: false, retry_after: 5 });
  if (state.unknown) return json({ verified: false, unknown: true });
  if (state.revoked) {
    await rpc('kubo_restore_forget', { member: id });
    return json({ verified: false, revoked: true });
  }
  return json({ verified: !!state.ok });
}

async function sweep(body, config) {
  const after = body.after == null || body.after === '' ? null : String(body.after);
  if (after !== null && !SNOWFLAKE.test(after)) return json({ error: 'Invalid cursor.' }, 400);
  const size = Math.min(Math.max(Number(body.size) || 5, 1), 5);
  const rows = await rpc('kubo_restore_page', { after_id: after, page_size: size });
  const revoked = [];
  let next = after;
  for (const row of rows) {
    let state;
    try {
      state = await probe(row, config);
    } catch {
      state = { unknown: true };
    }
    if (state.retry) return json({ revoked_ids: revoked, next, done: false, retry_after: 5 });
    if (state.revoked) {
      await rpc('kubo_restore_forget', { member: row.discord_id });
      revoked.push(String(row.discord_id));
    }
    next = String(row.discord_id);
  }
  return json({ revoked_ids: revoked, next, done: rows.length < size });
}

// A 403/404 is fatal only when the bot cannot add anyone. A banned member, a full server list or a
// role above the bot is one person: count them failed and keep going.
function blocksGuild(joined, progress) {
  const code = Number(joined.data?.code);
  if (joined.status === 404 || GUILD_FATAL.has(code)) return true;
  return !progress && FIRST_FATAL.has(code);
}

export async function pull(body, config) {
  const guildId = String(body.guild_id || '');
  const roles = (Array.isArray(body.role_ids) ? body.role_ids : []).map(String).filter(id => SNOWFLAKE.test(id)).slice(0, 5);
  const after = body.after == null ? null : String(body.after);
  if (!SNOWFLAKE.test(guildId) || (after !== null && !SNOWFLAKE.test(after))) return json({ error: 'Invalid guild or cursor.' }, 400);
  const size = Math.min(Math.max(Number(body.size) || 5, 1), PAGE_MAX);
  const rows = await rpc('kubo_restore_page', { after_id: after, page_size: size });
  const out = { added: 0, already: 0, revoked: 0, failed: 0, revoked_ids: [], failed_ids: [], next: after, done: false };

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
      out.revoked_ids.push(String(row.discord_id));
    } else if (state.failed) {
      out.failed++;
      out.failed_ids.push(String(row.discord_id));
    } else {
      const joined = await addToGuild(config, guildId, row.discord_id, state.access, roles);
      if (joined.status === 429) return json({ ...out, retry_after: Math.ceil(Number(joined.data?.retry_after) || 5) });
      const progress = out.added + out.already > 0;
      if ((joined.status === 403 || joined.status === 404) && blocksGuild(joined, progress)) {
        return json({ ...out, error: 'The bot cannot add members to that server. Make sure it is there with Create Invite and Manage Roles, and that the site and bot use the same Discord application.' }, 400);
      }
      if (joined.status === 201) out.added++;
      else if (joined.status === 204) out.already++;
      else if (joined.status === 401 || joined.data?.code === 50025) {
        await rpc('kubo_restore_forget', { member: row.discord_id });
        out.revoked++;
        out.revoked_ids.push(String(row.discord_id));
      } else {
        console.error('Restore: skipped member', row.discord_id, joined.status, joined.data?.code, joined.data?.message);
        out.failed++;
        out.failed_ids.push(String(row.discord_id));
      }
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
    if (body.action === 'status') return await status(body, config);
    if (body.action === 'sweep') return await sweep(body, config);
    if (body.action === 'pull') return await pull(body, config);
    return json({ error: 'Unknown action.' }, 400);
  } catch (error) {
    console.error('Restore API failed', error.message);
    return json({ error: error.status === 503 ? 'Database unavailable.' : 'Restore failed.' }, error.status || 500);
  }
}

export default {
  async fetch(request) {
    const config = configuration();
    if (request.method === 'POST') {
      if (!config) return json({ error: 'Verification is not configured.' }, 503);
      return botApi(request, config);
    }
    if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405, { Allow: 'GET, POST' });
    return redirect('/api/auth?action=login&returnTo=' + encodeURIComponent('/verify'));
  }
};
