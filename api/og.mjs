import { readFile } from 'node:fs/promises';
import { ImageResponse } from '@vercel/og';
import sharp from 'sharp';
import { SITE_NAME, THEME, findProject, compact, clip } from '../server/share.mjs';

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

// A photo as a JPEG data URI sized for the card, or '' if it cannot be used.
// Any format sharp reads (WebP, AVIF, PNG, JPEG, GIF) is converted, because the renderer only reads PNG and JPEG.
async function photo(url, width = W, height = H) {
  if (!url) return '';
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5000), redirect: 'follow' });
    const type = (response.headers.get('content-type') || '').split(';')[0].trim();
    if (!response.ok || !type.startsWith('image/')) return '';
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > 12_000_000) return '';
    const jpeg = await sharp(bytes, { animated: false, limitInputPixels: 50_000_000 }).rotate()
      .resize(width, height, { fit: 'cover', position: 'attention' }).flatten({ background: '#000' })
      .jpeg({ quality: 82, mozjpeg: true }).toBuffer();
    return 'data:image/jpeg;base64,' + jpeg.toString('base64');
  } catch {
    return '';
  }
}

const h = (type, style, ...children) => ({ type, props: { style: { display: 'flex', ...style }, children: children.flat().filter(c => c !== null && c !== false && c !== '') } });
const img = (src, style) => ({ type: 'img', props: { src, width: style.width, height: style.height, style } });

function chip(text, solid = false) {
  return h('div', { padding: '9px 20px', borderRadius: 999, fontSize: 22, fontWeight: 500, color: solid ? '#000' : '#fff',
    background: solid ? THEME : 'rgba(10,10,12,.55)', border: solid ? 'none' : '2px solid rgba(255,255,255,.22)' }, text);
}

const dot = h('div', { width: 6, height: 6, borderRadius: 3, background: '#7d7d86', margin: '0 18px' });

// Post-style card: the project's photo fills the frame, the text sits on a dark fade at the bottom.
function card(project, picture, avatar, host) {
  const titleSize = project.title.length > 40 ? 56 : project.title.length > 24 ? 66 : 80;
  const summary = clip(project.summary, 96);
  const backdrop = picture
    ? img(picture, { position: 'absolute', left: 0, top: 0, width: W, height: H, objectFit: 'cover' })
    : h('div', { position: 'absolute', left: 0, top: 0, width: W, height: H, background: '#050506',
        backgroundImage: `radial-gradient(circle at 78% 30%, ${THEME}2e, transparent 55%)` },
        img(LOGO, { position: 'absolute', right: 70, top: 40, width: 300, height: 347, opacity: 0.16 }));
  const shade = h('div', { position: 'absolute', left: 0, top: 0, width: W, height: H,
    backgroundImage: picture
      ? 'linear-gradient(180deg, rgba(0,0,0,.5) 0%, rgba(0,0,0,0) 22%, rgba(0,0,0,.55) 46%, rgba(0,0,0,.94) 72%, #000 100%)'
      : 'linear-gradient(180deg, rgba(0,0,0,0) 40%, rgba(0,0,0,.6) 100%)' });
  const top = h('div', { position: 'absolute', left: 48, top: 44, right: 48, alignItems: 'center' },
    h('div', { alignItems: 'center', padding: '10px 22px 10px 14px', borderRadius: 999, background: 'rgba(0,0,0,.6)', border: '2px solid rgba(255,255,255,.16)' },
      img(LOGO, { width: 34, height: 39 }),
      h('div', { fontSize: 24, fontWeight: 800, color: '#fff', marginLeft: 12 }, SITE_NAME)),
    h('div', { flex: 1 }),
    h('div', { gap: 12 }, [project.version && chip(project.version), project.category && chip(project.category, true)]));
  const by = h('div', { alignItems: 'center', flex: 1 },
    avatar ? img(avatar, { width: 44, height: 44, borderRadius: 22, marginRight: 14, border: '2px solid rgba(255,255,255,.25)' })
      : h('div', { width: 44, height: 44, borderRadius: 22, marginRight: 14, background: '#26262c', alignItems: 'center', justifyContent: 'center' },
          img(LOGO, { width: 22, height: 25 })),
    h('div', { fontSize: 26, fontWeight: 800, color: '#fff' }, clip(project.author || SITE_NAME, 28)),
    dot,
    h('div', { fontSize: 26, color: '#c9c9d1' }, compact(project.downloads) + ' downloads'),
    dot,
    h('div', { fontSize: 26, color: '#c9c9d1' }, project.files + (project.files === 1 ? ' file' : ' files')),
    h('div', { flex: 1 }),
    h('div', { fontSize: 24, fontWeight: 500, color: '#9a9aa3' }, host));
  const bottom = h('div', { position: 'absolute', left: 56, right: 56, bottom: 48, flexDirection: 'column' },
    h('div', { fontSize: titleSize, fontWeight: 800, color: '#fff', lineHeight: 1.04, letterSpacing: -2, textShadow: '0 4px 24px rgba(0,0,0,.7)',
      maxHeight: titleSize * 1.04 * 2, overflow: 'hidden' }, clip(project.title, 70)),
    summary && h('div', { marginTop: 14, fontSize: 28, color: '#d4d4da', lineHeight: 1.3, maxHeight: 37, overflow: 'hidden' }, summary),
    h('div', { marginTop: 26, height: 2, background: 'rgba(255,255,255,.14)' }),
    h('div', { marginTop: 22 }, by));
  return h('div', { position: 'relative', width: W, height: H, background: '#000', fontFamily: 'Inter, InterCyr', overflow: 'hidden' },
    backdrop, shade, top, bottom);
}

// /og/:id.png — a 1200×630 preview card for a project.
export default {
  async fetch(request) {
    const url = new URL(request.url);
    let project = null;
    try { project = await findProject(url.searchParams.get('id')); } catch { project = null; }
    if (!project) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'public, max-age=60' } });
    const [fontList, picture, avatar] = await Promise.all([loadFonts(), photo(project.image), photo(project.avatar, 96, 96)]);
    const host = (process.env.SHARE_HOST || url.host).replace(/^www\./, '');
    return new ImageResponse(card(project, picture, avatar, host), {
      width: W, height: H, fonts: fontList,
      headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800' }
    });
  }
};
