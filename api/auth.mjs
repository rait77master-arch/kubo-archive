import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const DISCORD = 'https://discord.com';
const API = DISCORD + '/api/v10';
const CDN = 'https://cdn.discordapp.com';
const CALLBACK = '/api/auth';
const OAUTH_COOKIE = '__Host-kubo-oauth';
const SESSION_COOKIE = '__Host-kubo-session';
const OAUTH_AGE = 600;
const SESSION_AGE = 7 * 24 * 3600;

function configuration() {
  const { DISCORD_REDIRECT_URI, DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET } = process.env;
  const SESSION_SECRET = process.env.SESSION_SECRET || (DISCORD_CLIENT_SECRET && createHmac('sha256', DISCORD_CLIENT_SECRET).update('kubo-session-v1').digest('hex'));
  let APP_ORIGIN;
  try { APP_ORIGIN = new URL(DISCORD_REDIRECT_URI).origin; } catch { return null; }
  if (!DISCORD_CLIENT_SECRET || !APP_ORIGIN || !/^\d{17,22}$/.test(DISCORD_CLIENT_ID || '') ||
      !/^[a-f0-9]{64}$/i.test(SESSION_SECRET || '')) return null;

  let app;
  try {
    app = new URL(APP_ORIGIN);
  } catch {
    return null;
  }
  if (DISCORD_REDIRECT_URI !== app.origin + '/api/auth/callback' || app.protocol !== 'https:' || app.username || app.password || app.pathname !== '/' || app.search || app.hash) {
    return null;
  }
  return {
    origin: app.origin,
    redirectUri: DISCORD_REDIRECT_URI,
    clientSecret: DISCORD_CLIENT_SECRET,
    clientId: DISCORD_CLIENT_ID,
    signingKey: Buffer.from(SESSION_SECRET, 'hex')
  };
}

function browserCookie(name, value, age) {
  return `${name}=${value}; Max-Age=${age}; Path=/; HttpOnly; Secure; SameSite=Lax`;
}

function getCookie(request, name) {
  const prefix = name + '=';
  const cookies = (request.headers.get('Cookie') || '').split(';').map(cookie => cookie.trim());
  return cookies.find(cookie => cookie.startsWith(prefix))?.slice(prefix.length) || '';
}

function signature(name, data, key) {
  return createHmac('sha256', key).update(name + '.' + data).digest('base64url');
}

function equals(a, b) {
  const first = Buffer.from(a);
  const second = Buffer.from(b);
  return first.length === second.length && timingSafeEqual(first, second);
}

function signedCookie(name, data, age, key) {
  const payload = Buffer.from(JSON.stringify({
    ...data,
    expires: Math.floor(Date.now() / 1000) + age
  })).toString('base64url');
  return browserCookie(name, payload + '.' + signature(name, payload, key), age);
}

function readSignedCookie(request, name, key) {
  const value = getCookie(request, name);
  const parts = /^([A-Za-z0-9_-]{1,2048})\.([A-Za-z0-9_-]{43})$/.exec(value);
  if (!parts) return null;
  const [,payload,mac] = parts;
  if (!equals(signature(name, payload, key), mac)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return data.expires > Math.floor(Date.now() / 1000) ? data : null;
  } catch {
    return null;
  }
}

function responseHeaders() {
  return new Headers({
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff'
  });
}

function redirect(location, cookies = []) {
  const headers = responseHeaders();
  headers.set('Location', location);
  for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  return new Response(null, { status: 303, headers });
}

function json(value, status = 200, cookie) {
  const headers = responseHeaders();
  if (cookie) headers.append('Set-Cookie', cookie);
  return Response.json(value, { status, headers });
}

function archiveRoute(route) {
  return typeof route === 'string' && /^#\/(?:[a-z][a-z0-9-]*|entry\/\d{1,9})?$/.test(route) ? route : '#/';
}

function archivePage(route, error) {
  return '/' + (error ? '?auth=' + error : '') + archiveRoute(route);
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
    scope: 'identify',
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
  const name = account.global_name || account.username;
  if (typeof account.id !== 'string' || !/^\d{17,22}$/.test(account.id) || typeof name !== 'string' || !name.trim()) {
    throw new Error('Incomplete Discord profile.');
  }
  return {
    id: account.id,
    name: name.trim().slice(0, 80),
    avatarUrl: discordAvatar(account.id, account.avatar, account.discriminator)
  };
}

async function finishLogin(request, url, config) {
  const original = readSignedCookie(request, OAUTH_COOKIE, config.signingKey);
  const clearOAuth = browserCookie(OAUTH_COOKIE, '', 0);
  const state = url.searchParams.get('state') || '';
  if (!original || !equals(original.state, state) || (url.searchParams.has('iss') && url.searchParams.get('iss') !== DISCORD)) {
    return redirect(archivePage(original?.route, 'invalid'), original ? [] : [clearOAuth]);
  }
  if (url.searchParams.has('error')) return redirect(archivePage(original.route, 'cancelled'), [clearOAuth]);
  const code = url.searchParams.get('code');
  if (!code || code.length > 1024) return redirect(archivePage(original.route, 'invalid'), [clearOAuth]);

  try {
    const profile = await getDiscordProfile(code, original.verifier, config);
    return redirect(archivePage(original.route), [
      clearOAuth,
      signedCookie(SESSION_COOKIE, { profile }, SESSION_AGE, config.signingKey)
    ]);
  } catch {
    return redirect(archivePage(original.route, 'failed'), [clearOAuth]);
  }
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const action = url.searchParams.get('action');
    const config = configuration();

    if (action === 'session') {
      if (request.method === 'GET') {
        const session = config && readSignedCookie(request, SESSION_COOKIE, config.signingKey);
        const profile = session?.profile;
        if (profile && !profile.avatarUrl) profile.avatarUrl = discordAvatar(profile.id);
        return json({ profile: profile || null });
      }
      if (request.method === 'DELETE') {
        if (!config || url.origin !== config.origin || request.headers.get('Origin') !== config.origin) {
          return json({ error: 'Origin not allowed.' }, 403);
        }
        return json({ profile: null }, 200, browserCookie(SESSION_COOKIE, '', 0));
      }
      return json({ error: 'Method not allowed.' }, 405);
    }

    if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);
    const route = url.searchParams.get('returnTo');
    if (!config) return redirect(archivePage(route, 'setup'));
    if (url.origin !== config.origin) {
      // Start OAuth from the configured domain so the callback receives the same host-only cookie.
      if (action === 'login') return redirect(config.origin + CALLBACK + '?action=login&returnTo=' + encodeURIComponent(archiveRoute(route)));
      return redirect(config.origin + archivePage(null, 'invalid'));
    }
    if (action === 'login') return startLogin(url, config);
    return finishLogin(request, url, config);
  }
};
