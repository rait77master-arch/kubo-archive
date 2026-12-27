// Project photos kept in R2.
// /media/images/... is the original (lightbox). /media/t/images/... is a small cached preview for cards.
import { IMAGE_KEY, presign, putObject, r2Config } from '../server/r2.mjs';
import { makeThumb, thumbKeyFor } from '../server/thumbs.mjs';

const THUMB_KEY = /^t\/(images\/\d{4}-\d{2}\/[0-9a-f]{32}\.(?:png|jpg|webp|gif))$/;

function redirect(config, key) {
  return new Response(null, { status: 302, headers: {
    Location: presign(config, 'GET', key, { expires: 86400 }),
    'Cache-Control': 'public, max-age=3600, s-maxage=3600'
  } });
}

async function r2Get(config, key) {
  const response = await fetch(presign(config, 'GET', key, { expires: 300 }), {
    redirect: 'error',
    signal: AbortSignal.timeout(20000)
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('storage ' + response.status);
  const bytes = Buffer.from(await response.arrayBuffer());
  return bytes.length ? bytes : null;
}

function webpResponse(bytes) {
  return new Response(bytes, { headers: {
    'Content-Type': 'image/webp',
    'Cache-Control': 'public, max-age=31536000, immutable',
    'CDN-Cache-Control': 'public, s-maxage=31536000, immutable',
    'Content-Length': String(bytes.length)
  } });
}

async function thumbnail(config, original) {
  const thumbKey = thumbKeyFor(original);
  const cached = await r2Get(config, thumbKey);
  if (cached) return webpResponse(cached);
  const source = await r2Get(config, original);
  if (!source || source.length > 18 * 1024 * 1024) return redirect(config, original);
  const webp = await makeThumb(source);
  try { await putObject(config, thumbKey, 'image/webp', webp); } catch (error) { console.error(error.message); }
  return webpResponse(webp);
}

export default {
  async fetch(request) {
    const key = new URL(request.url).searchParams.get('key') || '';
    const thumb = THUMB_KEY.exec(key);
    const config = r2Config();
    if (!thumb && !IMAGE_KEY.test(key)) return new Response('Not found', { status: 404 });
    if (!config) return new Response('Unavailable', { status: 503, headers: { 'Retry-After': '60' } });
    if (!thumb) return redirect(config, key);
    try {
      return await thumbnail(config, thumb[1]);
    } catch (error) {
      console.error(error.message);
      return redirect(config, thumb[1]);
    }
  }
};
