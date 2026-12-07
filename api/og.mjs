import { readFile } from 'node:fs/promises';
import { ImageResponse } from '@vercel/og';
import sharp from 'sharp';
import { SITE_NAME, THEME, findProject, compact, clip } from '../server/share.mjs';

const W = 1200, H = 630;
const LOGO = 'data:image/svg+xml;base64,' + Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="223 187 577 655"><path fill="#fff" fill-rule="evenodd" d="M496.8 838.9L497.0 839.0L497.0 683.2L497.0 527.4L478.8 517.0L460.6 506.5L459.8 506.2L459.0 505.8L458.8 639.4L458.5 773.0L437.2 760.9L416.0 748.8L416.0 614.6L415.9 480.5L397.2 469.8L378.5 459.1L378.2 614.3L378.0 769.4L379.0 770.4L380.0 771.4L438.3 805.2L496.5 838.9L496.8 838.9ZM530.2 837.2L533.5 835.2L578.0 809.5L622.5 783.9L623.7 782.7L624.9 781.5L635.4 763.2L646.0 744.9L646.0 692.7L646.0 640.5L638.0 632.5L630.0 624.5L630.0 623.7L630.0 622.8L638.0 605.8L646.0 588.9L646.0 536.5L646.0 484.2L635.3 478.0L624.7 471.9L623.5 472.2L622.3 472.5L574.7 500.0L527.0 527.5L527.0 683.3L527.0 839.2L530.2 837.2ZM565.8 772.7L565.0 773.1L565.0 732.7L565.0 692.2L585.8 680.5L606.5 668.7L607.2 668.3L608.0 667.9L608.0 708.3L608.0 748.8L587.2 760.5L566.5 772.3L565.8 772.7ZM345.2 751.0L345.8 751.0L323.0 660.3L300.2 569.6L323.1 505.1L346.0 440.6L345.7 440.4L345.5 440.2L325.5 428.6L305.6 417.0L285.5 467.2L265.5 517.3L265.2 455.4L265.0 393.5L251.8 386.0L238.6 378.5L232.8 375.2L227.0 371.9L227.2 527.6L227.5 683.3L246.2 694.1L265.0 704.9L265.2 643.3L265.5 581.6L285.5 655.0L305.5 728.4L325.0 739.7L344.5 751.0L345.2 751.0ZM678.6 751.0L679.2 751.0L728.9 722.4L778.5 693.7L787.8 688.3L797.0 682.9L797.0 527.4L797.0 371.8L790.2 375.6L783.5 379.4L757.5 394.5L731.5 409.6L704.8 425.0L678.0 440.5L678.0 595.7L678.0 751.0L678.6 751.0ZM721.2 683.1L716.0 686.2L716.2 574.0L716.5 461.8L737.0 449.9L757.5 438.0L758.2 438.0L759.0 438.0L759.0 549.8L759.0 661.5L742.7 670.8L726.5 680.0L721.2 683.1ZM570.2 627.1L565.0 630.2L565.2 589.5L565.5 548.8L585.5 537.3L605.5 525.8L606.8 525.3L608.0 524.8L608.0 565.1L608.0 605.5L591.7 614.8L575.5 624.0L570.2 627.1ZM511.7 501.0L512.8 501.0L544.4 482.8L576.1 464.7L574.8 463.5L573.5 462.3L537.0 441.2L500.5 420.2L485.1 411.4L469.6 402.5L577.6 402.0L685.5 401.5L733.2 374.0L780.8 346.5L780.6 346.3L780.3 346.0L649.4 344.4L518.5 342.8L517.9 342.1L517.3 341.5L514.6 266.6L512.0 191.7L511.6 191.3L511.2 190.8L463.1 218.5L415.0 246.2L415.0 308.2L415.0 370.2L413.5 369.6L411.9 369.0L359.9 339.0L307.8 308.9L306.6 309.2L305.3 309.5L274.2 327.5L243.0 345.5L243.0 346.0L243.0 346.5L248.8 349.7L254.5 352.9L382.5 426.9L510.5 500.9L511.7 501.0Z"/></svg>`).toString('base64');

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
