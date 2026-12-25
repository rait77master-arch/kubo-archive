import { SITE_NAME, THEME, findProject, findByPath, clip } from '../server/share.mjs';

const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);

// /p/:id — a page with link-preview tags for Discord, Telegram and others.
// People who open it are sent on to the project inside the site.
export default {
  async fetch(request) {
    const url = new URL(request.url);
    const origin = url.origin;
    const path = url.searchParams.get('path');
    let project = null;
    try { project = path ? await findByPath(path) : await findProject(url.searchParams.get('id')); }
    catch { project = null; }
    if (!project?.path) {
      return new Response(null, { status: 302, headers: { Location: origin + '/', 'Cache-Control': 'public, max-age=60' } });
    }
    const page = origin + '/' + project.path;
    // Old /p/123 links jump to the named address. The named page is what Discord previews.
    if (!path) {
      return new Response(null, { status: 302, headers: { Location: page, 'Cache-Control': 'public, max-age=300' } });
    }
    const target = origin + '/#/entry/' + project.id;
    const title = project.title + ' — ' + SITE_NAME;
    const description = clip(project.summary || 'Open this project on ' + SITE_NAME + '.', 200);
    const image = origin + '/og/' + project.id + '.png?v=7-' + project.stamp;
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="theme-color" content="${THEME}">
<link rel="canonical" href="${esc(page)}">
<link rel="icon" href="/kubo-logo.svg" type="image/svg+xml">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${SITE_NAME}">
<meta property="og:url" content="${esc(page)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:image" content="${esc(image)}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(project.title)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${esc(image)}">
<meta http-equiv="refresh" content="0;url=${esc(target)}">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#000;color:#fff;font:16px system-ui,sans-serif}a{color:#fff}</style>
</head><body><p><a href="${esc(target)}">Open ${esc(project.title)} on ${SITE_NAME}</a></p></body></html>`;
    return new Response(html, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=600'
      }
    });
  }
};
