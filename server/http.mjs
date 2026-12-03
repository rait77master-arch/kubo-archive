import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const SESSION_COOKIE = '__Host-kubo-session';
const SESSION_AGE = 7 * 86400;
const sessionPattern = /^[A-Za-z0-9_-]{43}$/;

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function appOrigin() {
  try {
    const uri = process.env.DISCORD_REDIRECT_URI;
    const url = new URL(uri);
    return url.protocol === 'https:' && uri === url.origin + '/api/auth/callback' ? url.origin : null;
  } catch {
    return null;
  }
}

export function signingKey() {
  return /^[a-f0-9]{64}$/i.test(process.env.SESSION_SECRET || '') ? Buffer.from(process.env.SESSION_SECRET, 'hex') : null;
}

export function safeEqual(a, b) {
  const first = Buffer.from(a);
  const second = Buffer.from(b);
  return first.length === second.length && timingSafeEqual(first, second);
}

export function getCookie(request, name) {
  const prefix = name + '=';
  const list = (request.headers.get('cookie') || '').split(';').map(item => item.trim());
  return list.find(item => item.startsWith(prefix))?.slice(prefix.length) || '';
}

export function cookie(name, value, age) {
  return `${name}=${value}; Max-Age=${age}; Path=/; HttpOnly; Secure; SameSite=Lax`;
}

function sign(purpose, value, key) {
  return createHmac('sha256', key).update(purpose + '.' + value).digest('base64url');
}

function tokenHash(value) {
  return createHash('sha256').update(value).digest('hex');
}

export function newSession(key) {
  const token = randomBytes(32).toString('base64url');
  return {
    cookie: cookie(SESSION_COOKIE, `v2.${token}.${sign('session-v2', token, key)}`, SESSION_AGE),
    hash: tokenHash(token),
    expires: new Date(Date.now() + SESSION_AGE * 1000).toISOString()
  };
}

export function sessionToken(request) {
  const key = signingKey();
  const [version, token, mac, extra] = getCookie(request, SESSION_COOKIE).split('.');
  if (!key || version !== 'v2' || extra !== undefined || !sessionPattern.test(token || '') ||
      !sessionPattern.test(mac || '') || !safeEqual(mac, sign('session-v2', token, key))) return null;
  return { hash: tokenHash(token), csrf: sign('csrf-v2', token, key) };
}

export function clearSession() {
  return cookie(SESSION_COOKIE, '', 0);
}

export function headers() {
  return new Headers({
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff'
  });
}

export function json(value, status = 200, extra = {}) {
  const resultHeaders = headers();
  for (const [name, value] of Object.entries(extra)) resultHeaders.set(name, value);
  return Response.json(value, { status, headers: resultHeaders });
}

export function redirect(location, cookies = []) {
  const resultHeaders = headers();
  resultHeaders.set('Location', location);
  for (const value of cookies) resultHeaders.append('Set-Cookie', value);
  return new Response(null, { status: 303, headers: resultHeaders });
}

export function requireOrigin(request) {
  const origin = appOrigin();
  if (!origin || new URL(request.url).origin !== origin || request.headers.get('origin') !== origin ||
      (request.headers.has('sec-fetch-site') && request.headers.get('sec-fetch-site') !== 'same-origin')) {
    throw new HttpError(403, 'Request origin is not allowed.');
  }
}

export function requireCsrf(request, session) {
  requireOrigin(request);
  if (!session) throw new HttpError(401, 'Sign in to continue.');
  const csrf = request.headers.get('x-kubo-csrf') || '';
  if (!sessionPattern.test(csrf) || !safeEqual(csrf, session.csrf)) {
    throw new HttpError(403, 'Request verification failed. Reload the page and try again.');
  }
}

export function errorResponse(error) {
  if (error instanceof HttpError) {
    const extra = error.status === 429 ? { 'Retry-After': '60' } : {};
    return json({ error: error.message }, error.status, extra);
  }
  console.error('Unexpected Kubo request failure', error?.name);
  return json({ error: 'The service is temporarily unavailable. Please try again.' }, 503);
}
