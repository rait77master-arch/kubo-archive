import { createHash, createHmac, randomBytes } from 'node:crypto';
import { rpc, resolveProfile } from '../server/database.mjs';
import { restoreSettings, verifyMember, isMember } from '../server/restore.mjs';
import { appOrigin, signingKey, cookie, getCookie, safeEqual, json, redirect,
  newSession, clearSession, sessionToken, requireCsrf, errorResponse } from '../server/http.mjs';

const DISCORD = 'https://discord.com';
const API = DISCORD + '/api/v10';
const CDN = 'https://cdn.discordapp.com';
const CALLBACK = '/api/auth';
const OAUTH_COOKIE = '__Host-kubo-oauth';
const OAUTH_AGE = 600;

function configuration() {
  const { DISCORD_REDIRECT_URI, DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET } = process.env;
  const origin = appOrigin();
  const key = signingKey();
  if (!origin || !key || !DISCORD_CLIENT_SECRET || !/^\d{17,22}$/.test(DISCORD_CLIENT_ID || '')) return null;
  return { origin, redirectUri: DISCORD_REDIRECT_URI, clientSecret: DISCORD_CLIENT_SECRET,
    clientId: DISCORD_CLIENT_ID, signingKey: key };
}

function signature(name, data, key) {
  return createHmac('sha256', key).update(name + '.' + data).digest('base64url');
}

function signedCookie(name, data, age, key) {
  const payload = Buffer.from(JSON.stringify({
    ...data,
    expires: Math.floor(Date.now() / 1000) + age
  })).toString('base64url');
  return cookie(name, payload + '.' + signature(name, payload, key), age);
}

function readSignedCookie(request, name, key) {
  const value = getCookie(request, name);
  const parts = /^([A-Za-z0-9_-]{1,2048})\.([A-Za-z0-9_-]{43})$/.exec(value);
  if (!parts) return null;
  const [,payload,mac] = parts;
  if (!safeEqual(signature(name, payload, key), mac)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return data.expires > Math.floor(Date.now() / 1000) ? data : null;
  } catch {
    return null;
  }
}

// '/verify' is the standalone verify page; everything else is an archive hash route.
function archiveRoute(route) {
  if (route === '/verify') return route;
  return typeof route === 'string' && /^#\/(?:[a-z][a-z0-9-]*|(?:entry|chat)\/\d{1,10}(?:\/\d{1,10})?)?$/.test(route) ? route : '#/';
}

function archivePage(route, error) {
  const target = archiveRoute(route);
  if (target === '/verify') return '/verify' + (error ? '?auth=' + error : '');
  return '/' + (error ? '?auth=' + error : '') + target;
}

function banPage(route, ban) {
  const params = new URLSearchParams({ auth: 'banned' });
  const reason = typeof ban?.reason === 'string' ? ban.reason.replace(/\s+/g, ' ').trim().slice(0, 180) : '';
  if (reason) params.set('reason', reason);
  if (typeof ban?.expiresAt === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(ban.expiresAt)) params.set('until', ban.expiresAt);
  const target = archiveRoute(route);
  if (target === '/verify') return '/verify?' + params;
  return '/?' + params + target;
}

function startLogin(url, config) {
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  const route = archiveRoute(url.searchParams.get('returnTo'));
  const authorize = new URL('/oauth2/authorize', DISCORD);
  authorize.search = new URLSearchParams({
    client_id: config.clientId,
    response_type: 'code',
    redirect_uri: config.redirectUri,
    scope: 'identify guilds.join',
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256'
  });
  return redirect(authorize.href, [
    signedCookie(OAUTH_COOKIE, { state, verifier, route }, OAUTH_AGE, config.signingKey)
  ]);
}

function discordAvatar(id, avatar, discriminator) {
  if (typeof avatar === 'string' && /^(?:a_)?[a-f0-9]{32}$/i.test(avatar)) {
    return `${CDN}/avatars/${id}/${avatar}.webp?size=128`;
  }
  const legacyTag = /^\d{4}$/.test(discriminator || '') && Number(discriminator) > 0;
  const index = legacyTag ? Number(discriminator) % 5 : Number((BigInt(id) >> 22n) % 6n);
  return `${CDN}/embed/avatars/${index}.png`;
}

async function getDiscordProfile(code, verifier, config) {
  const tokenResponse = await fetch(API + '/oauth2/token', {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: config.clientId,
      client_secret: config.clientSecret,
      code,
      redirect_uri: config.redirectUri,
      code_verifier: verifier
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(6000)
  });
  if (!tokenResponse.ok) throw new Error('Discord rejected the code exchange.');
  const token = await tokenResponse.json();
  if (typeof token.access_token !== 'string' || !token.access_token) throw new Error('Missing Discord access token.');

  const profileResponse = await fetch(API + '/users/@me', {
    headers: { Authorization: 'Bearer ' + token.access_token },
    redirect: 'error',
    signal: AbortSignal.timeout(6000)
  });
  if (!profileResponse.ok) throw new Error('Discord profile unavailable.');
  const account = await profileResponse.json();
  if (typeof account.id !== 'string' || !/^\d{17,22}$/.test(account.id) ||
      typeof account.username !== 'string' || !account.username.trim()) throw new Error('Incomplete Discord profile.');
  return { token, account: {
    id: account.id,
    username: Array.from(account.username.trim()).slice(0, 80).join(''),
    globalName: typeof account.global_name === 'string'
      ? Array.from(account.global_name.trim()).slice(0, 80).join('') || null : null,
    avatarUrl: discordAvatar(account.id, account.avatar, account.discriminator)
  } };
}

async function finishLogin(request, url, config) {
  const original = readSignedCookie(request, OAUTH_COOKIE, config.signingKey);
  const clearOAuth = cookie(OAUTH_COOKIE, '', 0);
  const state = url.searchParams.get('state') || '';
  if (!original || !safeEqual(original.state, state) || (url.searchParams.has('iss') && url.searchParams.get('iss') !== DISCORD)) {
    return redirect(archivePage(original?.route, 'invalid'), original ? [] : [clearOAuth]);
  }
  if (url.searchParams.has('error')) return redirect(archivePage(original.route, 'cancelled'), [clearOAuth]);
  const code = url.searchParams.get('code');
  if (!code || code.length > 1024) return redirect(archivePage(original.route, 'invalid'), [clearOAuth]);

  try {
    const { token, account } = await getDiscordProfile(code, original.verifier, config);
    const session = newSession(config.signingKey);
    const signedIn = await rpc('kubo_signin', { account, token: session.hash, expires: session.expires });
    if (signedIn?.banned === true) return redirect(banPage(original.route, signedIn), [clearOAuth]);
    const settings = restoreSettings(config.signingKey);
    try {
      await verifyMember(token, account, settings);
    } catch (error) {
      console.error('Sign-in verification failed', error.message);
    }
    // Hard membership check: must be in the server after add attempt
    const member = await isMember(settings, account.id);
    if (!member) {
      return redirect(archivePage(original.route, 'notmember'), [clearOAuth]);
    }
    return redirect(archivePage(original.route), [clearOAuth, session.cookie]);
  } catch (error) {
    return redirect(archivePage(original.route, error.status === 503 ? 'database' : 'failed'), [clearOAuth]);
  }
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const action = url.searchParams.get('action');
    const config = configuration();

    if (action === 'session') {
      try {
        if (request.method === 'GET') {
          const { token, profile, banned } = await resolveProfile(request);
          if (banned) {
            if (token) await rpc('kubo_session', { token: token.hash, revoke: true }).catch(() => null);
            return json({ profile: null, banned }, 200, token ? { 'Set-Cookie': clearSession() } : {});
          }
          return json({ profile, csrf: profile ? token.csrf : null });
        }
        if (request.method === 'DELETE') {
          const token = sessionToken(request);
          requireCsrf(request, token);
          await rpc('kubo_session', { token: token.hash, revoke: true });
          return json({ profile: null }, 200, { 'Set-Cookie': clearSession() });
        }
        return json({ error: 'Method not allowed.' }, 405, { Allow: 'GET, DELETE' });
      } catch (error) {
        return errorResponse(error);
      }
    }

    if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);
    const route = url.searchParams.get('returnTo');
    if (!config) return redirect(archivePage(route, 'setup'));
    if (url.origin !== config.origin) {
      if (action === 'login') return redirect(config.origin + CALLBACK + '?action=login&returnTo=' + encodeURIComponent(archiveRoute(route)));
      return redirect(config.origin + archivePage(null, 'invalid'));
    }
    if (action === 'login') return startLogin(url, config);
    return finishLogin(request, url, config);
  }
};
