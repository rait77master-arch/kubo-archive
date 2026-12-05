import { readFile } from 'node:fs/promises';
import { ImageResponse } from '@vercel/og';
import { SITE_NAME, findProject, compact, clip } from '../server/share.mjs';

const W = 1200, H = 630;
const LOGO = 'data:image/svg+xml;base64,' + Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 177.2 204"><g fill="#fff"><g transform="matrix(.866 -.5 .866 .5 0 50)"><g transform="translate(5 5) scale(.9)"><path d="M0 0H24V40L64 0H100L52 50L100 100H64L24 60V100H0Z"/></g></g><g transform="matrix(.866 .5 0 1 0 50)"><g transform="translate(5 5) scale(.9)"><path d="M0 0H14V40L29 0H44L27 50L44 100H29L14 60V100H0Z"/><path transform="translate(56 0)" d="M0 0H14V86H30V0H44V100H0Z"/></g></g><g transform="matrix(.866 -.5 0 1 86.6 100)"><g transform="translate(5 5) scale(.9)"><path fill-rule="evenodd" d="M0 0H36L44 8V42L38 50L44 58V92L36 100H0ZM14 14V40H30V14ZM14 60V86H30V60Z"/><path fill-rule="evenodd" transform="translate(56 0)" d="M0 0H44V100H0ZM14 14V86H30V14Z"/></g></g></g></svg>`).toString('base64');

let fonts;
function loadFonts() {
  const file = name => readFile(new URL('../server/fonts/inter-' + name + '-normal.woff', import.meta.url));
  fonts ??= Promise.all(['latin-500', 'latin-800', 'cyrillic-500', 'cyrillic-800'].map(file)).then(([l5, l8, c5, c8]) => [
    { name: 'Inter', data: l5, weight: 500, style: 'normal' },
    { name: 'Inter', data: l8, weight: 800, style: 'normal' },
    { name: 'InterCyr', data: c5, weight: 500, style: 'normal' },
    { name: 'InterCyr', data: c8, weight: 800, style: 'normal' }
  ]).catch(error => { fonts = null; throw error; });
  return fonts;
}

// The project's first photo as a data URI, or '' if it cannot be used.
async function photo(url) {
  if (!url) return '';
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(4000), redirect: 'follow' });
    const type = (response.headers.get('content-type') || '').split(';')[0].trim();
    if (!response.ok || !['image/png', 'image/jpeg', 'image/gif'].includes(type)) return '';
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > 6_000_000) return '';
    return `data:${type};base64,${bytes.toString('base64')}`;
  } catch {
    return '';
  }
}

const h = (type, style, ...children) => ({ type, props: { style: { display: 'flex', ...style }, children: children.flat().filter(c => c !== null && c !== false && c !== '') } });
const img = (src, style) => ({ type: 'img', props: { src, style } });

function chip(text, color) {
  return h('div', { padding: '8px 18px', borderRadius: 999, fontSize: 22, fontWeight: 500,
    color, border: `2px solid ${color}55`, background: `${color}1f` }, text);
}

function stat(value, label) {
  return h('div', { flexDirection: 'column', marginRight: 52 },
    h('div', { fontSize: 44, fontWeight: 800, color: '#fff', lineHeight: 1 }, value),
    h('div', { fontSize: 20, color: '#8a8a93', marginTop: 8 }, label));
}

function card(project, picture, host) {
  const titleSize = project.title.length > 34 ? 54 : project.title.length > 20 ? 64 : 76;
  const chips = [project.category && chip(project.category, project.color), project.version && chip(project.version, '#9aa4ff')];
  const left = h('div', { flexDirection: 'column', flex: 1, padding: '52px 40px 48px 56px', minWidth: 0 },
    h('div', { alignItems: 'center' },
      img(LOGO, { width: 44, height: 51 }),
      h('div', { fontSize: 26, fontWeight: 800, color: '#fff', marginLeft: 16 }, SITE_NAME)),
    h('div', { marginTop: 34, gap: 12, flexWrap: 'wrap' }, chips),
    h('div', { marginTop: 26, fontSize: titleSize, fontWeight: 800, color: '#fff', lineHeight: 1.06,
      letterSpacing: -1.5, maxHeight: titleSize * 1.06 * 3, overflow: 'hidden' }, clip(project.title, 60)),
    project.author && h('div', { marginTop: 18, fontSize: 24, color: '#9a9aa3' }, 'by ' + clip(project.author, 32)),
    h('div', { flex: 1 }),
    h('div', { alignItems: 'flex-end' },
      stat(compact(project.downloads), 'downloads'),
      stat(String(project.files), project.files === 1 ? 'file' : 'files'),
      h('div', { flex: 1 }),
      h('div', { fontSize: 22, fontWeight: 500, color: '#c9c9d1', marginBottom: 4 }, host)));
  const right = h('div', { width: 500, padding: '40px 40px 40px 0' },
    picture
      ? h('div', { width: '100%', height: '100%', borderRadius: 28, overflow: 'hidden', border: '2px solid #26262c' },
          img(picture, { width: '100%', height: '100%', objectFit: 'cover', borderRadius: 26 }))
      : h('div', { width: '100%', height: '100%', borderRadius: 28, border: '2px solid #26262c', alignItems: 'center', justifyContent: 'center',
          backgroundImage: `radial-gradient(circle at 50% 40%, ${project.color}33, #0b0b0e 70%)` },
          img(LOGO, { width: 190, height: 220 })));
  return h('div', { width: W, height: H, background: '#000', padding: 28, fontFamily: 'Inter, InterCyr' },
    h('div', { width: '100%', height: '100%', borderRadius: 40, border: '2px solid #1f1f25', overflow: 'hidden',
      backgroundImage: `linear-gradient(135deg, #111116 0%, #08080a 55%, ${project.color}14 100%)` }, left, right));
}

// /og/:id.png — a 1200×630 preview card for a project.
export default {
  async fetch(request) {
    const url = new URL(request.url);
    let project = null;
    try { project = await findProject(url.searchParams.get('id')); } catch { project = null; }
    if (!project) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'public, max-age=60' } });
    const [fontList, picture] = await Promise.all([loadFonts(), photo(project.image)]);
    const host = (process.env.SHARE_HOST || url.host).replace(/^www\./, '');
    return new ImageResponse(card(project, picture, host), {
      width: W, height: H, fonts: fontList,
      headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800' }
    });
  }
};
