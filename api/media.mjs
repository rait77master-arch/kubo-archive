// Project photos kept in R2: /media/images/... sends the browser to a short-lived R2 link.
// The redirect is cached at the edge for an hour, well inside the link's one-day lifetime.
import { IMAGE_KEY, presign, r2Config } from '../server/r2.mjs';

export default {
  async fetch(request) {
    const key = new URL(request.url).searchParams.get('key') || '';
    const config = r2Config();
    if (!IMAGE_KEY.test(key)) return new Response('Not found', { status: 404 });
    if (!config) return new Response('Unavailable', { status: 503, headers: { 'Retry-After': '60' } });
    return new Response(null, { status: 302, headers: {
      Location: presign(config, 'GET', key, { expires: 86400 }),
      'Cache-Control': 'public, max-age=3600, s-maxage=3600'
    } });
  }
};
