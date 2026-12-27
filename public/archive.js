const LOGO_VIEWBOX='223 187 577 655';
const LOGO_PATH='M496.8 838.9L497.0 839.0L497.0 683.2L497.0 527.4L478.8 517.0L460.6 506.5L459.8 506.2L459.0 505.8L458.8 639.4L458.5 773.0L437.2 760.9L416.0 748.8L416.0 614.6L415.9 480.5L397.2 469.8L378.5 459.1L378.2 614.3L378.0 769.4L379.0 770.4L380.0 771.4L438.3 805.2L496.5 838.9L496.8 838.9ZM530.2 837.2L533.5 835.2L578.0 809.5L622.5 783.9L623.7 782.7L624.9 781.5L635.4 763.2L646.0 744.9L646.0 692.7L646.0 640.5L638.0 632.5L630.0 624.5L630.0 623.7L630.0 622.8L638.0 605.8L646.0 588.9L646.0 536.5L646.0 484.2L635.3 478.0L624.7 471.9L623.5 472.2L622.3 472.5L574.7 500.0L527.0 527.5L527.0 683.3L527.0 839.2L530.2 837.2ZM565.8 772.7L565.0 773.1L565.0 732.7L565.0 692.2L585.8 680.5L606.5 668.7L607.2 668.3L608.0 667.9L608.0 708.3L608.0 748.8L587.2 760.5L566.5 772.3L565.8 772.7ZM345.2 751.0L345.8 751.0L323.0 660.3L300.2 569.6L323.1 505.1L346.0 440.6L345.7 440.4L345.5 440.2L325.5 428.6L305.6 417.0L285.5 467.2L265.5 517.3L265.2 455.4L265.0 393.5L251.8 386.0L238.6 378.5L232.8 375.2L227.0 371.9L227.2 527.6L227.5 683.3L246.2 694.1L265.0 704.9L265.2 643.3L265.5 581.6L285.5 655.0L305.5 728.4L325.0 739.7L344.5 751.0L345.2 751.0ZM678.6 751.0L679.2 751.0L728.9 722.4L778.5 693.7L787.8 688.3L797.0 682.9L797.0 527.4L797.0 371.8L790.2 375.6L783.5 379.4L757.5 394.5L731.5 409.6L704.8 425.0L678.0 440.5L678.0 595.7L678.0 751.0L678.6 751.0ZM721.2 683.1L716.0 686.2L716.2 574.0L716.5 461.8L737.0 449.9L757.5 438.0L758.2 438.0L759.0 438.0L759.0 549.8L759.0 661.5L742.7 670.8L726.5 680.0L721.2 683.1ZM570.2 627.1L565.0 630.2L565.2 589.5L565.5 548.8L585.5 537.3L605.5 525.8L606.8 525.3L608.0 524.8L608.0 565.1L608.0 605.5L591.7 614.8L575.5 624.0L570.2 627.1ZM511.7 501.0L512.8 501.0L544.4 482.8L576.1 464.7L574.8 463.5L573.5 462.3L537.0 441.2L500.5 420.2L485.1 411.4L469.6 402.5L577.6 402.0L685.5 401.5L733.2 374.0L780.8 346.5L780.6 346.3L780.3 346.0L649.4 344.4L518.5 342.8L517.9 342.1L517.3 341.5L514.6 266.6L512.0 191.7L511.6 191.3L511.2 190.8L463.1 218.5L415.0 246.2L415.0 308.2L415.0 370.2L413.5 369.6L411.9 369.0L359.9 339.0L307.8 308.9L306.6 309.2L305.3 309.5L274.2 327.5L243.0 345.5L243.0 346.0L243.0 346.5L248.8 349.7L254.5 352.9L382.5 426.9L510.5 500.9L511.7 501.0Z';
const $=id=>document.getElementById(id),app=$('app'),modal=$('modal'),profileDialog=$('profileDialog');const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));let cats={};let categoryList=[];const cat=slug=>cats[slug]||['Other','#8a8f9e'];let entries=[];let catalogRequest=null;let catalogLoaded=false;let user = '', accountProfile = null, csrfToken = null;const canUse=()=>!!accountProfile?.verified;const fmt=n=>(Number(n)||0).toLocaleString('en-US');
const discordInvite = 'https://discord.gg/xbPFykgEX4';

function nav() {
  $('account').innerHTML = accountProfile
    ? `<button type="button" id="profileButton" class="profile-button" data-profile-id="${esc(accountProfile.id)}" aria-label="Account" aria-haspopup="dialog" aria-controls="profileDialog">${avatarMarkup(accountProfile)}</button>`
    : '<button type="button" id="loginButton" class="login-button" aria-label="Log in with Discord" data-login>' + ico('user') + '<span>Log in</span></button>';
  updateNotificationBadge();
  renderSideMenu();
  if (currentPage() === 'settings') settingsPage();
}

function setActiveTab(page) {
  const tab = ['settings','themes','moderation','roles','accounts'].includes(page) ? 'settings'
    : ['rules','users','requests','credits','bot'].includes(page) ? page : (page === 'entry' || !page || cats[page] || page === 'all') ? 'home' : '';
  document.querySelectorAll('[data-nav]').forEach(link => {
    const on = link.dataset.nav === tab;
    link.classList.toggle('on', on);
    if (on) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
  });
}

const SESSION_URL = '/api/auth?action=session';
const DRAFT_KEY = 'kubo-discord-login-draft';
const AUTH_MESSAGES = {
  setup: 'Discord login is not configured yet. Check the Production environment variables in Vercel.',
  cancelled: 'Discord sign-in was cancelled. You can try again when you’re ready.',
  invalid: 'This sign-in attempt expired or could not be verified. Please try again.',
  failed: 'Discord could not complete sign-in. Please try again.',
  database: 'Your Discord account was verified. Online services are unavailable, so sign-in could not be saved.'
};
let sessionKnown = false;
let redirectingToLogin = false;
let signingOut = false;
let sessionReady;
// The last known account and catalog are kept in this browser so a returning visitor sees
// their buttons and the project list at once; the server still checks every action.
const PROFILE_CACHE = 'kubo-profile-v1';
const CATALOG_CACHE = 'kubo-catalog-v1';
let profileGuessed = false;
function readCache(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } }
function writeCache(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }

function applyProfile(profile, csrf = null, cached = false) {
  const before = JSON.stringify(accountProfile ?? null);
  const same = before === JSON.stringify(profile ?? null);
  accountProfile = profile;
  user = profile?.name || '';
  csrfToken = csrf;
  if (!cached) writeCache(PROFILE_CACHE, { profile: profile ?? null });
  // The guessed account was right: keep the page as it is, only the CSRF token was missing.
  if (!cached && profileGuessed && same) {
    syncGuestGate();
    scheduleNotifications(0);
    return;
  }
  if (!user) {
    if (profileDialog.open && !$('profileLogout').hidden) profileDialog.close();
    $('notificationsDialog').close();
    notificationCount = 0;
  }
  nav();
  if (typeof syncAddButton === 'function') syncAddButton();
  updateDiscussionAccount();
  if (!cached) scheduleNotifications(0);
  // A project page drawn for the guessed account is redrawn for the real one.
  if (!cached && profileGuessed && !same && currentPage() === 'entry') {
    const id = +location.hash.replace(/^#\/?/, '').split('/')[1];
    if (id) detail(id);
  }
}

async function loadSession() {
  try {
    const response = await fetch(SESSION_URL, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (response.ok) {
      const session = await response.json();
      applyProfile(session.profile, session.csrf);
    }
  } catch {
    // The archive remains available when the session service is offline.
  }
}

function showAuthNotice(message) {
  $('modalBody').innerHTML = `<h2>Discord sign-in</h2><p>${esc(message)}</p>`;
  if (!modal.open) modal.showModal();
}

async function login(returnTarget) {
  if (redirectingToLogin) return;
  await sessionReady;
  if (redirectingToLogin) return;
  if (user && canUse()) {  // signed in but not verified: sign in again to grant "join servers"
    returnTarget?.focus({preventScroll:true});
    return;
  }

  redirectingToLogin = true;
  const page = location.hash === '#' || !location.hash ? '#/' : location.hash;
  const form = $('discussionForm');
  const field = $('discussionText');
  if (form && (field.value || form.dataset.replyTo)) {
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify({page, text:field.value, reply:discussions?.reply || null}));
    } catch {}
  }
  toggleMenu(false);
  location.assign('/api/auth?' + new URLSearchParams({action:'login',returnTo:page}));
}

function restoreLoginDraft() {
  try {
    const draft = JSON.parse(sessionStorage.getItem(DRAFT_KEY));
    sessionStorage.removeItem(DRAFT_KEY);
    const form = $('discussionForm');
    if (!form || !draft || draft.page !== (location.hash || '#/')) return;
    $('discussionText').value = typeof draft.text === 'string' ? draft.text.slice(0, 1000) : '';
    if (draft.reply) restoreReply(draft.reply);
  } catch {}
}

async function logout() {
  if (signingOut) return;
  signingOut = true;
  const button = $('profileLogout');
  const status = $('profileStatus');
  button.disabled = true;
  status.hidden = true;
  try {
    const response = await fetch(SESSION_URL, {method:'DELETE', headers:{'X-Kubo-CSRF':csrfToken}, signal:AbortSignal.timeout(8000)});
    if (!response.ok) throw new Error('Logout failed.');
    toggleMenu(false);
    applyProfile(null);
    $('loginButton').focus({preventScroll:true});
    if (['moderation','users','roles','entry'].includes(currentPage())) route();
  } catch {
    status.textContent = 'Could not log out. Please try again.';
    status.hidden = false;
  } finally {
    button.disabled = false;
    signingOut = false;
  }
}

function reportLoginResult() {
  const url = new URL(location.href);
  const result = url.searchParams.get('auth');
  if (!result) return;
  url.searchParams.delete('auth');
  history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  if (Object.hasOwn(AUTH_MESSAGES, result)) showAuthNotice(AUTH_MESSAGES[result]);
}
function author(e,interactive=false){const role=e.author?roleBadge(e.author):'';if(interactive)return `<div class="row project-author">${personButton(e.author)}${role}</div>`;const name=e.author?.name||'Former member';return `<div class="row project-author">${avatarMarkup(e.author)}<span>${esc(name)}</span>${role}</div>`}
function voteCounts(rating,downloads){const up=rating?fmt(rating.up):'–',down=rating?fmt(rating.down):'–';return `<span class="card-vote-counts" aria-label="${up} likes, ${down} dislikes${downloads==null?'':', '+fmt(downloads)+' downloads'}">${ico('up')} ${up} · ${ico('down')} ${down}${downloads==null?'':` · ↓ ${fmt(downloads)}`}</span>`}
function safeImage(url){try{const u=new URL(url);return u.protocol==='https:'?u.href:''}catch{return ''}}
// Cards and tiles ask for a small cached preview. The lightbox still uses the original.
function cardImage(url){
  const src=safeImage(url);
  if(!src)return '';
  try{
    const u=new URL(src);
    const match=u.pathname.match(/^\/media\/(images\/\d{4}-\d{2}\/[0-9a-f]{32}\.(?:png|jpg|webp|gif))$/);
    if(!match)return src;
    u.pathname='/media/t/'+match[1];
    return u.href;
  }catch{return src}
}
function placeholder(e){return `<span class="ph-logo">${logoSvg()}</span>`}
function thumbMarkup(e,eager){const full=safeImage(e.images?.[0]||'');const src=cardImage(full);if(!src)return placeholder(e);const fullAttr=src!==full?` data-full="${esc(full)}"`:'';return `<img src="${esc(src)}"${fullAttr} alt="" loading="${eager?'eager':'lazy'}"${eager?' fetchpriority="high"':''} decoding="async" referrerpolicy="no-referrer">`}
document.addEventListener('error',event=>{
  const img=event.target;
  if(!(img instanceof HTMLImageElement)||!img.dataset.full||img.getAttribute('src')===img.dataset.full)return;
  img.src=img.dataset.full;
  img.removeAttribute('data-full');
},true);
function daysAgo(date){if(!Number.isFinite(date))return 'today';const d=Math.floor((Date.now()-date)/86400000);return d<1?'today':d+'d'}
function card(e,eager){const href='#/entry/'+e.id,files=e.links.length;
  return `<article class="card" data-href="${href}" style="--accent:${cat(e.c)[1]}">
  <a class="thumb" href="${href}" tabindex="-1" aria-hidden="true">${thumbMarkup(e,eager)}<span class="th-tag">${esc(cat(e.c)[0])}</span></a>
  <div class="cb"><h3><a href="${href}">${esc(e.title)}</a></h3><p class="desc">${esc(e.desc)}</p>
    <div class="cmeta"><span class="cauthor">${avatarMarkup(e.author)}<span class="cauthor-name"><b>${esc(e.author?.name||'Former member')}</b>${e.author?roleBadge(e.author):''}</span></span>
      <span class="cstats"><span class="cstat" title="Downloads" aria-label="${fmt(e.downloads)} downloads">${ico('download')}${fmt(e.downloads)}</span><span class="cstat cstat-time">${daysAgo(e.date)}</span></span></div>
    ${files?`<div class="cf"><button type="button" class="dl" data-download-open="${e.id}" aria-label="Download ${esc(e.title)}">${ico('download')}<span>Download</span></button></div>`:''}</div></article>`}
function isAdmin(){return can('projects')}
function toEntry(p){return {id:p.id,c:p.category,path:p.path||'',title:p.title,desc:p.summary,text:p.text,author:p.author,version:p.version,license:p.license,links:p.links||[],images:p.images||[],downloads:Number(p.downloads)||0,date:Date.parse(p.date)}}
function applyCatalog(data){
  categoryList=data.categories;
  cats=Object.fromEntries(categoryList.map(c=>[c.slug,[c.name,c.color]]));
  entries=data.projects.map(toEntry);
  archiveRatings=Object.fromEntries(data.projects.map(p=>[p.id,p.rating]));
  catalogLoaded=true;
}
let catalogSettled=true;
// force: fetch a fresh copy. join: with force, reuse a request that is still on its way.
async function loadCatalog(force=false,join=false){
  if(catalogRequest&&(!force||(join&&!catalogSettled)))return catalogRequest;
  catalogSettled=false;
  const request=catalogRequest=(async()=>{
    const data=await apiGet('catalog');
    if(catalogRequest===request){applyCatalog(data);writeCache(CATALOG_CACHE,data)}
  })().finally(()=>{if(catalogRequest===request)catalogSettled=true});
  try{await request}catch(error){if(catalogRequest===request)catalogRequest=null;throw error}
}
const PAGE_SIZE = 24;
const listingStates = new Map();
let listingRoute = '';
let returnToListing = null;
let previousWasEntry = false;

const SORTS = ['Newest','Oldest','Top','Downloads'];
function search() {
  return `<div class="filt" id="archiveSearch">
    <div class="chip-row"><div class="chips" id="filter" role="radiogroup" aria-label="Category"></div></div>
    <div class="tbar"><span class="vc"><b id="visibleCount">0</b> projects</span><span class="tbar-tools"><span id="addSlot"></span>
      <div class="sdrop"><button type="button" class="sbtn" id="sortButton" aria-haspopup="true" aria-expanded="false">${ico('sort')}<span id="sortLabel">Downloads</span>${ico('chevronDown')}</button>
        <div class="smenu" id="sort" role="radiogroup" aria-label="Sort by">${SORTS.map(s => `<button type="button" role="radio" data-sort="${s}">${s}</button>`).join('')}</div></div></span></div>
  </div>`;
}
function filterChips(state) {
  const count = slug => slug === 'all' ? entries.length : entries.filter(e => e.c === slug).length;
  return [['all','All'], ...Object.keys(cats).map(k => [k, cats[k][0]])].map(([slug, name]) =>
    `<button type="button" class="chip" role="radio" aria-checked="${state.category === slug}" data-category="${esc(slug)}">${slug === 'all' ? ico('grid') : `<i class="cdot" style="--c:${esc(cats[slug][1])}"></i>`}${esc(name)}<span class="chip-count">${catalogLoaded ? count(slug) : ''}</span></button>`).join('');
}
function markSegment(container, attr, value) {
  container?.querySelectorAll(`[data-${attr}]`).forEach(b => b.setAttribute('aria-checked', String(b.dataset[attr] === value)));
}
// Home opens on the Clients filter; with no such filter, on All.
const DEFAULT_CATEGORY = /^clients?$/i;
function defaultCategory() {
  const found = categoryList.find(c => DEFAULT_CATEGORY.test(c.slug) || DEFAULT_CATEGORY.test(c.name));
  return found ? found.slug : 'all';
}
function refreshFilters() {
  const chips = $('filter');
  if (!chips) return;
  const state = listingStates.get(listingRoute);
  if (state.category === null && categoryList.length) state.category = defaultCategory();
  if (state.category !== null && state.category !== 'all' && !cats[state.category]) state.category = 'all';
  chips.innerHTML = filterChips(state);
  markSegment($('sort'), 'sort', state.sort);
  if ($('sortLabel')) $('sortLabel').textContent = state.sort;
  syncAddButton();
}
function updateFilters(change = {}) {
  const state = listingStates.get(listingRoute);
  listingStates.set(listingRoute, {...state, ...change, page:1});
  refreshFilters();
  grid();
}
function syncAddButton() {
  const slot = $('addSlot');
  if (!slot) return;
  const want = (isAdmin() ? 'a' : '') + (isOwner() ? 'f' : '');
  if (slot.dataset.tools === want) return;
  slot.dataset.tools = want;
  slot.innerHTML = (isAdmin() ? `<button type="button" class="sbtn add-project" data-project-new aria-label="Add project">${ico('plus')}<span>Add project</span></button>` : '')
    + (isOwner() ? `<button type="button" class="sbtn add-project" data-manage-filters aria-label="Filters">${ico('tag')}<span>Filters</span></button>` : '');
}
function grid() {
  syncAddButton();
  const state = listingStates.get(listingRoute);
  const query = state.q.trim().toLowerCase();
  const list = entries.filter(e =>
    (state.category === 'all' || state.category === null || state.category === e.c) &&
    [e.title,e.desc,e.author?.name||''].join(' ').toLowerCase().includes(query)
  );
  const sorters = {
    Newest:(a,b) => b.date - a.date,
    Oldest:(a,b) => a.date - b.date,
    Top:(a,b) => entryScore(b) - entryScore(a),
    Downloads:(a,b) => b.downloads - a.downloads || b.date - a.date
  };
  list.sort(sorters[state.sort]);
  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  state.page = Math.min(state.page, pages);
  const offset = (state.page - 1) * PAGE_SIZE;
  const visible = list.slice(offset, offset + PAGE_SIZE);
  if ($('visibleCount')) $('visibleCount').textContent = fmt(list.length);
  $('grid').innerHTML = visible.map((e,i)=>card(e,i===0)).join('') ||
    `<p class="community-empty">${catalogLoaded ? (entries.length ? 'No matching projects.' : 'No projects yet.') : 'Loading projects…'}</p>`;
  $('pageStatus').textContent = visible.length
    ? `Showing ${offset + 1}–${offset + visible.length} of ${list.length} entries. Page ${state.page} of ${pages}.`
    : '';
  $('pagination').innerHTML = pages > 1
    ? `<button type="button" data-page="${state.page - 1}" ${state.page === 1 ? 'disabled' : ''}>Prev</button>`
      + Array.from({length:pages}, (_,index) => {
        const page = index + 1;
        return `<button type="button" aria-label="Page ${page}" ${page === state.page ? 'aria-current="page"' : ''} data-page="${page}">${page}</button>`;
      }).join('')
      + `<button type="button" data-page="${state.page + 1}" ${state.page === pages ? 'disabled' : ''}>Next</button>`
    : '';
}
function goToPage(page) {
  const state = listingStates.get(listingRoute);
  if (page === state.page || page < 1) return;
  state.page = page;
  grid();
  $('grid').focus({preventScroll:true});
  $('grid').scrollIntoView({block:'start'});
}
function showListing(route) {
  listingRoute = route;
  if (!listingStates.has(route)) {
    const category = route ? route : null;  // null: the default filter, picked once the filters are known
    listingStates.set(route, {q:'',category,sort:'Downloads',page:1});
  }
  app.innerHTML = `<h1 class="sr-only">${route ? esc(cats[route]?.[0] || 'All uploads') : 'Kubo Archive'}</h1>
    <div class="home-col">${search()}
    ${discordBanner()}
    <p id="pageStatus" class="sr-only" role="status"></p>
    <div class="grid" id="grid" role="region" aria-label="Archive results" tabindex="-1"></div>
    <div class="pagination" id="pagination" role="navigation" aria-label="Archive pages"></div></div>`;
  refreshFilters();
  grid();
  loadArchiveRatings();
  loadDiscordInfo();
}
document.addEventListener('click', event => {
  if (event.target.closest('a[href^="#/entry/"],.card[data-href]') && $('grid')) {
    returnToListing = {hash:location.hash || '#/', scroll:window.scrollY};
  }
});
function backArchive() {
  location.hash = returnToListing?.hash || '#/';
}
async function detail(id, focus){
  const signal=activePage.signal;
  if(!catalogLoaded)loadCatalog().catch(()=>{});  // fetched alongside the session, not after it
  if(!profileGuessed)await sessionReady;
  if(signal.aborted)return;
  if(!catalogLoaded){
    app.innerHTML=`<div class="detail">${skeleton(3)}</div>`;
    try{await loadCatalog()}catch(error){if(!signal.aborted){app.innerHTML='<div class="detail"><div class="panel" id="entryError"></div></div>';pageError($('entryError'),error,route)}return}
    if(signal.aborted)return;
  }
  const e=entries.find(e=>e.id===id);
  if(!e){app.innerHTML='<div class="detail"><p><a href="#/" data-back-archive>← Back to archive</a></p><div class="panel"><h2>Project not found</h2><p>It may have been removed.</p></div></div>';return}
  const manage=isAdmin()?`<div class="row manage"><button type="button" class="icon-button" data-project-edit="${e.id}" aria-label="Edit project">${ico('pencil')}</button><button type="button" class="icon-button danger" data-project-delete="${e.id}" aria-label="Delete project">${ico('trash')}</button></div>`:'';
  const photos=e.images.map(safeImage).filter(Boolean);
  const slides=photos.length?photos.map((src,i)=>{const small=cardImage(src);const fullAttr=small!==src?` data-full="${esc(src)}"`:'';return `<button type="button" class="sl" data-photo="${i}" aria-label="Open photo ${i+1}"><img src="${esc(small)}"${fullAttr} alt="" loading="${i?'lazy':'eager'}" decoding="async" referrerpolicy="no-referrer" draggable="false"></button>`}).join('')
    :`<div class="sl sl-empty" style="--accent:${cat(e.c)[1]}">${placeholder(e)}</div>`;
  const gallery=`<div class="project-gallery car${photos.length===1?' single':''}" id="car" role="group" aria-label="Photos">${slides}</div>${photos.length>1?`<div class="dots" id="carDots">${photos.map((_,i)=>`<i class="${i?'':'on'}"></i>`).join('')}</div>`:''}`;
  const files=e.links.length;
  const downloadButton=!files?'':canUse()?`<button type="button" class="pdl download-open" data-download-open="${id}" aria-expanded="false" aria-controls="pdlFiles">${ico('download')}<span>Download</span><span class="file-count">${files} ${files===1?'file':'files'}</span></button>`
    :`<button type="button" class="pdl download-open download-locked" data-login-required="download files">${ico('discord')}<span>${accountProfile?'Verify to download':'Log in to download'}</span><span class="file-count">${files} ${files===1?'file':'files'}</span></button>`;
  const tags=[e.version&&`<span class="ptag ptag-version">${ico('tag')}${esc(e.version)}</span>`,e.license&&`<span class="ptag">${esc(e.license)}</span>`].filter(Boolean).join('');
  const when=daysAgo(e.date)==='today'?'today':daysAgo(e.date)+' ago';
  const description=e.text?.trim()&&e.text.trim()!==e.desc?.trim()?`<section class="psec pdesc" aria-labelledby="descTitle"><h2 class="psec-title" id="descTitle">Description</h2><p class="content-text">${esc(e.text)}</p></section>`:'';
  app.innerHTML=`<div class="detail pj"><p class="back-row"><a href="#/" class="back" data-back-archive>${ico('chevronLeft')}<span>Back to archive</span></a></p>
  ${gallery}
  <section class="phead"><div class="row between project-top"><span class="pcat"><i class="cdot" style="--c:${cat(e.c)[1]}"></i>${esc(cat(e.c)[0])}</span><div class="row">${manage}<button type="button" class="icon-button share-button" data-share="${id}" aria-label="Share project" title="Share">${ico('share')}</button></div></div>
    <h1>${esc(e.title)}</h1>${e.desc?`<p class="short">${esc(e.desc)}</p>`:''}${tags?`<div class="ptags">${tags}</div>`:''}
    <div class="pby">${author(e,true)}</div>
    <div class="pmeta"><span>${ico('clock')}${when}</span><span>${ico('download')}<b data-download-count>${fmt(e.downloads)}</b> downloads</span></div>
    <div class="pact">${downloadButton}</div>${files&&canUse()?`<div class="pdl-files pfile-list" id="pdlFiles" role="region" aria-label="Files" hidden>${e.links.map((link,i)=>{let host='';try{host=storedFile(link.url)?['Kubo Archive',fileSize(link.size)].filter(Boolean).join(' · '):new URL(link.url).hostname}catch{}
      return `<div class="pfile"><span class="file-type" aria-hidden="true">${esc(fileType(link.url))}</span><span class="file-info"><b>${esc(link.label)}</b><small>${esc(host)}</small></span><button type="button" class="pfile-get" data-download="${id}" data-link="${i}" aria-label="Download ${esc(link.label)}">${ico('download')}</button></div>`}).join('')}</div>`:''}</section>
  ${description}
  ${commentSection(id)}</div>`;
  mountGallery();
  expandPendingFiles(id);
  mountComments(id, focus)}
async function shareProject(id){
  const e=entries.find(e=>e.id===id);if(!e)return;
  const url=location.origin+(e.path?'/'+e.path:'/p/'+id);
  if(navigator.share&&matchMedia('(pointer:coarse)').matches){try{await navigator.share({title:e.title+' — Kubo Archive',url});return}catch(error){if(error?.name==='AbortError')return}}
  try{await navigator.clipboard.writeText(url);showToast('Link copied — paste it in Discord')}
  catch{const field=document.createElement('textarea');field.value=url;field.setAttribute('readonly','');field.style.position='fixed';field.style.opacity='0';document.body.append(field);field.select();
    const ok=document.execCommand('copy');field.remove();showToast(ok?'Link copied — paste it in Discord':url,!ok)}
}
function openPhoto(index){
  const e=entries.find(e=>e.id===+location.hash.split('/')[2]);const photos=(e?.images||[]).map(safeImage).filter(Boolean);if(!photos[index])return;
  openLightbox(photos,index);
}
function fileType(url){try{const ext=new URL(url).pathname.split('/').pop().split('.').slice(1).pop();return ext&&/^[a-z0-9]{1,5}$/i.test(ext)?ext.toUpperCase():'LINK'}catch{return 'LINK'}}
function fileSize(n){if(n==null||n==='')return '';n=Number(n);const u=['B','KB','MB','GB'];let i=0;while(n>=1024&&i<3){n/=1024;i++}return `${n<10&&i?n.toFixed(1):Math.round(n)} ${u[i]}`}
function storedFile(url){try{return /^\/(?:storage\/v1\/object\/public\/project-files|r2\/files)\//.test(new URL(url).pathname)}catch{return false}}
function storedName(url){try{const u=new URL(url);return u.searchParams.get('download')||decodeURIComponent(u.pathname.split('/').pop())}catch{return ''}}
let expandFilesFor=null;
function openDownloads(id){
  const e=entries.find(e=>e.id===id);if(!e)return;
  if(!canUse())return requireLogin('download files');
  const list=$('pdlFiles'),button=app.querySelector(`.pact [data-download-open="${id}"]`);
  // From a card on the home page: open the project with its files shown.
  if(!list||!button){expandFilesFor=id;location.hash='#/entry/'+id;return}
  const open=list.hidden;list.hidden=!open;button.setAttribute('aria-expanded',String(open));
  if(open)list.scrollIntoView({block:'nearest',behavior:'smooth'});
}
function expandPendingFiles(id){if(expandFilesFor!==id)return;expandFilesFor=null;const list=$('pdlFiles');if(list&&list.hidden)openDownloads(id)}
async function download(id,link=0){
  const e=entries.find(e=>e.id===id);if(!e)return;
  if(!canUse())return requireLogin('download files');
  const tab=window.open('','_blank');
  try{
    const {url}=await apiGet('download',{id,link});
    e.downloads++;
    const count=app.querySelector('[data-download-count]');if(count)count.textContent=fmt(e.downloads);
    if(tab){tab.opener=null;tab.location.href=url}else location.href=url;
  }catch(error){tab?.close();if(error.status===401||error.status===403&&/verify/i.test(error.message)){if(error.status===401&&accountProfile)applyProfile(null);requireLogin('download files')}else showToast(error.message,true)}
}
const MAX_PHOTOS=8,MAX_FILES=10,PHOTO_TYPES=['image/png','image/jpeg','image/webp','image/gif'];
function photoTile(url){const shown=cardImage(url)||url;return `<div class="pf-photo" data-image-row><img src="${esc(shown)}" alt="" decoding="async" referrerpolicy="no-referrer"><input type="hidden" name="image_url" value="${esc(url)}"><span class="pf-cover-tag">Cover</span><button type="button" class="pf-remove" data-remove-row aria-label="Remove photo">${ico('close')}</button></div>`}
function fileRow(link={}){
  const file=link.size!=null||storedFile(link.url||'');
  const label=esc(link.label||'Download');
  return `<div class="pf-file" data-link-row>
    <span class="file-type${file?'':' is-link'}" aria-hidden="true">${file?esc(fileType(link.url)):ico('link')}</span>
    <div class="pf-file-main"><input name="link_label" maxlength="40" value="${label}" aria-label="Button name" placeholder="Button name, e.g. Download">
      ${file?`<small>${esc(storedName(link.url))}${link.size!=null?' · '+fileSize(link.size):''}</small><input type="hidden" name="link_url" value="${esc(link.url)}">`
        :`<input name="link_url" type="url" maxlength="500" placeholder="https://…" aria-label="Download link" value="${esc(link.url||'')}" required>`}
      <input type="hidden" name="link_size" value="${link.size??''}"></div>
    <button type="button" class="icon-button danger" data-remove-row aria-label="Remove">${ico('trash')}</button></div>`;
}
function projectFields(e={}){
  const first=e.c&&cats[e.c]?e.c:Object.keys(cats)[0];
  const chips=Object.keys(cats).map(k=>`<label class="pf-chip" style="--c:${esc(cats[k][1])}"><input type="radio" name="category" value="${esc(k)}" required ${k===first?'checked':''}><span>${esc(cats[k][0])}</span></label>`).join('');
  return `<div class="pf">
  <section class="pf-section"><h3 class="pf-title"><span class="pf-num">1</span>About</h3>
    <label>Title<input name="title" maxlength="120" required value="${esc(e.title||'')}" placeholder="Project name"></label>
    <label>Short description<input name="summary" maxlength="200" required value="${esc(e.desc||'')}" placeholder="One line shown on the card"></label>
    <label>Full description<textarea name="text" rows="5" maxlength="5000" required placeholder="Features, how to install, changelog…">${esc(e.text||'')}</textarea></label></section>
  <section class="pf-section"><h3 class="pf-title"><span class="pf-num">2</span>Filter</h3><div class="pf-chips" role="radiogroup" aria-label="Filter">${chips}</div></section>
  <section class="pf-section"><h3 class="pf-title"><span class="pf-num">3</span>Photos<small>${MAX_PHOTOS} max · the first is the cover</small></h3>
    <div class="pf-photos" data-image-list>${(e.images||[]).map(photoTile).join('')}<label class="pf-add-photo" data-add-photo>${ico('image')}<span>Add photos</span><input type="file" accept="image/*" multiple data-upload-image hidden></label></div></section>
  <section class="pf-section"><h3 class="pf-title"><span class="pf-num">4</span>Downloads<small>${MAX_FILES} max</small></h3>
    <div class="pf-files" data-link-list>${(e.links||[]).map(fileRow).join('')}</div>
    <div class="seg pf-mode" role="radiogroup" aria-label="Add a download as"><button type="button" role="radio" aria-checked="true" data-link-mode="file">${ico('upload')}<span>File</span></button><button type="button" role="radio" aria-checked="false" data-link-mode="link">${ico('link')}<span>Link</span></button></div>
    <label class="pf-add pf-drop" data-add-file>${ico('upload')}<span><b>Upload file</b><small>up to 5 GB · choose or drop it here</small></span><input type="file" multiple data-upload-file hidden></label>
    <button type="button" class="pf-add" data-add-link hidden>${ico('link')}<span><b>Add link</b><small>any https:// URL</small></span></button></section>
  <p class="pf-note">Only share your own projects or ones you have permission to distribute.</p></div>`;
}
function projectPayload(form){
  if($('actionFields').querySelector('[data-uploading]'))throw new ApiError(400,'Wait for the uploads to finish.');
  const payload=Object.fromEntries(['title','category','summary','text'].map(k=>[k,form.get(k)||'']));
  const labels=form.getAll('link_label'),urls=form.getAll('link_url'),sizes=form.getAll('link_size');
  payload.links=urls.map((url,i)=>{const link={label:(labels[i]||'').trim()||'Download',url:url.trim()};if(sizes[i]!=='')link.size=Number(sizes[i]);return link}).filter(link=>link.url);
  if(!payload.links.length)throw new ApiError(400,'Add at least one download link.');
  payload.images=form.getAll('image_url').map(url=>url.trim()).filter(Boolean);
  return payload;
}
function uploadingRow(){
  return `<div class="pf-photo pf-busy" data-uploading><span class="spinner" aria-hidden="true"></span><small>Uploading…</small></div>`;
}
// Phone photos are large: keep a sharp-enough WebP and drop the original bytes.
async function preparePhoto(file){
  if(file.type==='image/gif')return file;
  let bitmap;try{bitmap=await createImageBitmap(file,{imageOrientation:'from-image'})}catch{return file}
  const scale=Math.min(1,1920/Math.max(bitmap.width,bitmap.height));
  const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close?.();
  const blob=await new Promise(done=>canvas.toBlob(done,'image/webp',.8));
  if(blob&&blob.size&&blob.size<file.size)return blob;
  return file;
}
async function uploadPhoto(file,list){
  const add=list.querySelector('[data-add-photo]');
  add.insertAdjacentHTML('beforebegin',uploadingRow());
  const tile=add.previousElementSibling;
  try{
    const photo=await preparePhoto(file);
    if(!PHOTO_TYPES.includes(photo.type))throw new ApiError(415,'Use a PNG, JPEG, WebP or GIF photo.');
    if(photo.size>4*1024*1024)throw new ApiError(413,'The photo must be 4 MB or smaller.');
    await sessionReady;
    const response=await apiFetch(apiUrl('image_upload'),{method:'POST',headers:{'Content-Type':photo.type,'X-Kubo-CSRF':csrfToken},body:photo},60000);
    const {url}=await responseData(response);
    tile.outerHTML=photoTile(url);
  }catch(error){tile.remove();showToast(error.message,true)}
}
const MAX_FILE_SIZE=5*1024*1024*1024;
function fileUploadRow(name){
  return `<div class="pf-file pf-busy" data-uploading><span class="file-type" aria-hidden="true"><span class="spinner"></span></span>
    <div class="pf-file-main"><b class="pf-file-name">${esc(name)}</b><small data-upload-progress>Starting…</small>
    <progress max="100" value="0" data-upload-bar></progress></div>
    <button type="button" class="icon-button danger" data-cancel-upload aria-label="Cancel upload">${ico('close')}</button></div>`;
}
// The site hands out a one-hour upload link; the browser then sends the file straight to storage.
async function uploadFile(file,list){
  list.insertAdjacentHTML('beforeend',fileUploadRow(file.name));
  const row=list.lastElementChild,note=row.querySelector('[data-upload-progress]'),bar=row.querySelector('[data-upload-bar]');
  const xhr=new XMLHttpRequest();let cancelled=false;
  row.querySelector('[data-cancel-upload]').addEventListener('click',()=>{cancelled=true;xhr.abort();row.remove()});
  try{
    if(file.size>MAX_FILE_SIZE)throw new ApiError(413,'Files must be 5 GB or smaller.');
    if(!file.size)throw new ApiError(400,'That file is empty.');
    const ticket=await apiWrite('file_upload',{name:file.name,size:file.size});
    if(cancelled)return;
    await new Promise((done,fail)=>{
      xhr.open('PUT',ticket.uploadUrl);
      xhr.setRequestHeader('Content-Type',file.type||'application/octet-stream');
      xhr.upload.onprogress=e=>{if(!e.lengthComputable)return;const p=Math.round(e.loaded/e.total*100);bar.value=p;note.textContent=`${p}% · ${fileSize(e.loaded)} of ${fileSize(e.total)}`};
      xhr.onload=()=>xhr.status>=200&&xhr.status<300?done():fail(new ApiError(503,'The upload failed. Please try again.'));
      xhr.onerror=()=>fail(new ApiError(503,'Connection lost during the upload. Please try again.'));
      xhr.onabort=()=>fail(new ApiError(499,'Upload cancelled.'));
      xhr.send(file);
    });
    const label=file.name.replace(/\.[^.]+$/,'').slice(0,40)||'Download';
    row.outerHTML=fileRow({label,url:ticket.url,size:ticket.size});
  }catch(error){if(cancelled)return;row.remove();showToast(error.message,true)}
}
async function uploadFiles(files){
  const list=$('actionFields').querySelector('[data-link-list]');
  const room=MAX_FILES-list.children.length;
  if(files.length>room)showToast(`Up to ${MAX_FILES} downloads.`,true);
  await Promise.all(files.slice(0,Math.max(0,room)).map(file=>uploadFile(file,list)));
}
// Files can also be dropped on the upload area.
for(const type of ['dragenter','dragover'])$('actionFields').addEventListener(type,event=>{
  const zone=event.target.closest?.('[data-add-file]');if(!zone||!event.dataTransfer?.types.includes('Files'))return;
  event.preventDefault();event.dataTransfer.dropEffect='copy';zone.classList.add('is-drop');
});
$('actionFields').addEventListener('dragleave',event=>{const zone=event.target.closest?.('[data-add-file]');if(zone&&!zone.contains(event.relatedTarget))zone.classList.remove('is-drop')});
$('actionFields').addEventListener('drop',event=>{
  const zone=event.target.closest?.('[data-add-file]');if(!zone)return;
  event.preventDefault();zone.classList.remove('is-drop');
  const files=[...(event.dataTransfer?.files||[])];if(files.length)uploadFiles(files);
});
$('actionFields').addEventListener('click',event=>{
  const button=event.target.closest('button');if(!button)return;
  if(button.hasAttribute('data-link-mode')){
    const fields=$('actionFields'),link=button.dataset.linkMode==='link';
    button.parentElement.querySelectorAll('[data-link-mode]').forEach(b=>b.setAttribute('aria-checked',String(b===button)));
    fields.querySelector('[data-add-file]').hidden=link;fields.querySelector('[data-add-link]').hidden=!link;
    return;
  }
  if(button.hasAttribute('data-add-link')){const list=$('actionFields').querySelector('[data-link-list]');if(list.children.length<MAX_FILES){list.insertAdjacentHTML('beforeend',fileRow({label:'Download',url:''}));list.lastElementChild.querySelector('input[name="link_url"]').focus()}else showToast(`Up to ${MAX_FILES} downloads.`,true)}
  else if(button.hasAttribute('data-remove-row'))button.closest('[data-link-row],[data-image-row]').remove();
});
$('actionFields').addEventListener('change',async event=>{
  const input=event.target;
  if(input.matches('[data-upload-file]')&&input.files.length){const files=[...input.files];input.value='';await uploadFiles(files);return}
  if(input.matches('[data-upload-image]')&&input.files.length){
    const list=$('actionFields').querySelector('[data-image-list]');const files=[...input.files];input.value='';
    const room=MAX_PHOTOS-list.querySelectorAll('[data-image-row],[data-uploading]').length;
    if(files.length>room)showToast(`Up to ${MAX_PHOTOS} photos.`,true);
    for(const file of files.slice(0,Math.max(0,room)))await uploadPhoto(file,list);
  }
});

// ---- filters (owner only): pencil to rename, bin to delete ----
function filterRow(c){
  const name=esc(c.name);
  return `<div class="flt-row" data-filter-row="${esc(c.slug)}"><span class="flt-swatch" style="background:${esc(c.color)}"></span>
    <span class="flt-name"><b>${name}</b><small>${c.count?`${c.count} project${c.count===1?'':'s'}`:'Empty'}</small></span>
    <button type="button" class="icon-button" data-filter-edit="${esc(c.slug)}" aria-label="Edit ${name}">${ico('pencil')}</button>
    <button type="button" class="icon-button danger" data-filter-delete="${esc(c.slug)}" aria-label="Delete ${name}" ${c.count?'disabled title="Move or delete its projects first"':''}>${ico('trash')}</button></div>`;
}
function filterEditRow(c){
  return `<div class="flt-row editing" data-filter-row="${esc(c.slug)}"><input type="color" class="flt-color" value="${esc(c.color)}" aria-label="Color">
    <input class="flt-input" maxlength="30" value="${esc(c.name)}" aria-label="Filter name" data-filter-input>
    <button type="button" class="icon-button ok" data-filter-save="${esc(c.slug)}" aria-label="Save">${ico('check')}</button>
    <button type="button" class="icon-button" data-filter-cancel aria-label="Cancel">${ico('close')}</button></div>`;
}
function filterConfirmRow(c){
  return `<div class="flt-row confirming" data-filter-row="${esc(c.slug)}"><span class="flt-swatch" style="background:${esc(c.color)}"></span>
    <span class="flt-name"><b>Delete “${esc(c.name)}”?</b></span>
    <button type="button" class="pill-button danger fill" data-filter-confirm="${esc(c.slug)}">Delete</button>
    <button type="button" class="pill-button" data-filter-cancel>Cancel</button></div>`;
}
function renderFilterRows(){const list=$('filterRows');if(list)list.innerHTML=categoryList.map(filterRow).join('')||'<p class="community-empty">No filters yet.</p>'}
async function filtersChanged(message){
  showToast(message);
  await loadCatalog(true).catch(()=>{});
  renderFilterRows();
  if($('grid'))refreshFilters(),grid();
}
async function filterAction(button,run,message){
  button.disabled=true;
  try{await run();await filtersChanged(message)}
  catch(error){button.disabled=false;reportActionError(error)}
}
function manageFilters(){
  if(!isOwner())return;
  openAction('Filters',`<p class="action-note">Filters group projects on Home. A filter can be deleted once it is empty.</p>
    <div class="flt-list" id="filterRows"></div>
    <div class="flt-new"><div class="field-label">New filter</div><input name="name" maxlength="30" placeholder="e.g. Resource packs" aria-label="New filter name">${colorPicker('#5c8dff')}</div>`,
    'Add filter',async form=>{
      const name=(form.get('name')||'').trim();
      if(!name)throw new ApiError(400,'Type a name for the new filter.');
      await apiWrite('category_create',{name,color:form.get('color')});
      $('actionForm').querySelector('[name="name"]').value='';
      await filtersChanged('Filter added');
    },null,{keepOpen:true});
  renderFilterRows();
}
$('actionFields').addEventListener('click',event=>{
  const button=event.target.closest('button');if(!button)return;
  const find=slug=>categoryList.find(c=>c.slug===slug);
  const swap=(slug,markup)=>{const row=$('actionFields').querySelector(`[data-filter-row="${CSS.escape(slug)}"]`);if(row)row.outerHTML=markup};
  if(button.dataset.filterEdit){renderFilterRows();swap(button.dataset.filterEdit,filterEditRow(find(button.dataset.filterEdit)));$('actionFields').querySelector('[data-filter-input]')?.focus()}
  else if(button.dataset.filterDelete){renderFilterRows();swap(button.dataset.filterDelete,filterConfirmRow(find(button.dataset.filterDelete)))}
  else if(button.hasAttribute('data-filter-cancel'))renderFilterRows();
  else if(button.dataset.filterConfirm){const slug=button.dataset.filterConfirm;filterAction(button,()=>apiWrite('category_delete',{slug}),'Filter deleted')}
  else if(button.dataset.filterSave)saveFilter(button);
});
function saveFilter(button){
  const row=button.closest('[data-filter-row]');const slug=row.dataset.filterRow;
  const name=row.querySelector('[data-filter-input]').value.trim();
  if(!name){showToast('The filter needs a name.',true);return}
  filterAction(button,()=>apiWrite('category_update',{slug,name,color:row.querySelector('.flt-color').value}),'Filter saved');
}
$('actionFields').addEventListener('keydown',event=>{
  if(event.key==='Enter'&&event.target.matches('[data-filter-input]')){event.preventDefault();saveFilter(event.target.closest('[data-filter-row]').querySelector('[data-filter-save]'))}
  else if(event.key==='Escape'&&event.target.matches('[data-filter-input]')){event.preventDefault();event.stopPropagation();renderFilterRows()}
});
async function newProject(){
  await sessionReady;if(!isAdmin())return;
  let retry=null;
  if(!Object.keys(cats).length){try{await loadCatalog(true)}catch(error){showToast(error.message,true);return}}
  openAction('Add project',projectFields(),'Publish project',form=>{
    const payload=projectPayload(form),stamp=JSON.stringify(payload);
    if(retry?.stamp!==stamp)retry={stamp,id:crypto.randomUUID()};
    return apiWrite('project_create',{...payload,requestId:retry.id});
  },async result=>{showToast('Project published');await loadCatalog(true).catch(()=>{});location.hash='#/entry/'+result.id},{wide:true});
}
function editProject(id){
  const e=entries.find(e=>e.id===id);if(!e||!isAdmin())return;
  openAction('Edit project',projectFields(e),'Save changes',form=>apiWrite('project_update',{id,...projectPayload(form)}),
    async()=>{showToast('Project saved');await loadCatalog(true).catch(()=>{});route()},{wide:true});
}
function deleteProject(id){
  const e=entries.find(e=>e.id===id);if(!e||!isAdmin())return;
  openAction('Delete project',`<p>Delete <b>${esc(e.title)}</b>? It will disappear from the catalog.</p>`,'Delete project',()=>apiWrite('project_delete',{id}),
    async()=>{showToast('Project deleted');await loadCatalog(true).catch(()=>{});location.hash='#/'},{danger:true});
}
function route() {
  toggleMenu(false);
  leaveCommunityPage();
  const [page,id,focus] = location.hash.replace(/^#\/?/,'').split('/');
  document.body.classList.toggle('chat-route', page === 'chat');
  setActiveTab(page);
  for (const id of ['downloadDialog','sideMenu','searchDialog','lightbox']) $(id).close();
  const restoreScroll = previousWasEntry && returnToListing?.hash === (location.hash || '#/');
  if (page === 'entry') detail(+id, +focus || null);
  else if (['chat','community','post','organizations'].includes(page)) { location.replace('#/'); return; }  // removed sections
  else if (page === 'users') showMembers();
  else if (page === 'accounts') showUsers();
  else if (page === 'requests') showRequests();
  else if (page === 'rules') showRules();
  else if (page === 'credits') showCredits();
  else if (page === 'bot') showBot();
  else if (page === 'moderation') showModeration();
  else if (page === 'roles') showRoles();
  else if (page === 'verify') location.replace('/verify');  // the verify page stands alone
  else if (page === 'settings') settingsPage();
  else if (page === 'themes') { location.replace('#/settings'); return; }
  else if (page === 'discord') app.innerHTML = `<div class="detail panel"><h2>Discord</h2><a class="row" href="${discordInvite}" target="_blank" rel="noopener noreferrer">${ico('discord')} Open the Kubo Archive server</a></div>`;
  else showListing(page);
  previousWasEntry = page === 'entry';
  app.classList.remove('route-in'); void app.offsetWidth; app.classList.add('route-in');
  window.scrollTo(0, restoreScroll ? returnToListing.scroll : 0);
}
const iconPaths={
  share:'<path d="M12 15V3M7 8l5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>',
  bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
  organizations:'<path d="M3 20V9l9-5 9 5v11H3ZM9 20v-7h6v7"/>',
  community:'<path d="M5 3h10l4 4v14H5ZM8 11h8m-8 4h8"/>',
  moderation:'<path d="M12 3 4 6v6c0 4 4 7 8 9 4-2 8-5 8-9V6ZM9 12l2 2 4-4"/>',
  pencil:'<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/>',
  trash:'<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  upload:'<path d="M12 16V4M7 9l5-5 5 5M5 20h14"/>',
  link:'<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4L12 5.6"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2"/>',
  image:'<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="m21 16-5-5-9 9"/>',
  key:'<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M14 9l2 2"/>',
  tag:'<path d="M3 12V4h8l10 10-8 8Z"/><circle cx="7.5" cy="8.5" r="1.3"/>',
  lock:'<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  check:'<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  ban:'<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
  arrowUp:'<path d="M12 19V5M6 11l6-6 6 6"/>',
  arrowDown:'<path d="M12 5v14M6 13l6 6 6-6"/>',
  message:'<path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-5 4V6a1 1 0 0 1 1-1Z"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  search:'<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  logout:'<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11"/>',
  users:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1-3.5 3.6-5.5 6.5-5.5s5.5 2 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c1.8.8 3 2.6 3.5 5.2"/>',

  home:'<path d="m3 11 9-8 9 8v9H3Z"/><path d="M9 20v-6h6v6"/>',
  sort:'<path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4"/>',chevronDown:'<path d="m6 9 6 6 6-6"/>',chevronLeft:'<path d="m15 18-6-6 6-6"/>',
  rules:'<path d="M5 4h11l3 3v13H5Z"/><path d="M9 10h6M9 14h6M9 18h3"/>',star:'<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9Z"/>',
  request:'<rect x="3" y="3" width="18" height="18" rx="5"/><path d="M12 8v8M8 12h8"/>',megaphone:'<path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1Z"/><path d="M15 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12"/>',
  send:'<path d="M22 2 11 13M22 2l-7 20-4-9-9-4z"/>',
  up:'<path d="M7 10v11"/><path d="M15 5.9 14 10h5.8a2 2 0 0 1 1.9 2.6l-2.3 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.8a2 2 0 0 0 1.8-1.1L12 2a3.1 3.1 0 0 1 3 3.9Z"/>',
  down:'<path d="M17 14V3"/><path d="M9 18.1 10 14H4.2a2 2 0 0 1-1.9-2.6l2.3-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.8a2 2 0 0 0-1.8 1.1L12 22a3.1 3.1 0 0 1-3-3.9Z"/>',
  reply:'<path d="m10 6-6 6 6 6M4 12h11a5 5 0 0 1 5 5v2"/>',
  refresh:'<path d="M20 11a8 8 0 0 0-14.6-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.6 4.5L20 16M20 20v-4h-4"/>',
  chat:'<path d="M21 11a9 9 0 0 1-9 9H3l2-5a9 9 0 1 1 16-4Z"/>',discord:'<path d="M5 5l4-1 1 2h4l1-2 4 1 3 12-5 3-2-3H9l-2 3-5-3Z"/><circle cx="8" cy="12" r="1"/><circle cx="16" cy="12" r="1"/>',settings:'<circle cx="12" cy="12" r="4"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/>',comment:'<path d="M21 11a9 9 0 0 1-9 9H3l2-5a9 9 0 1 1 16-4Z"/>',menu:'<path d="M5 7h14M5 12h14M5 17h14"/>',grid:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',list:'<rect x="3" y="4" width="5" height="5" rx="1.2"/><rect x="3" y="15" width="5" height="5" rx="1.2"/><path d="M12 6.5h9M12 17.5h9"/>',download:'<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',chevron:'<path d="m9 6 6 6-6 6"/>',palette:'<path d="M12 3a9 9 0 1 0 0 18c1 0 1.6-.8 1.6-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.8-1.7 1.7-1.7H16a5 5 0 0 0 5-5c0-4-4-7.2-9-7.2Z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10.5" cy="7.5" r="1"/><circle cx="15" cy="7.5" r="1"/>',moon:'<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/>',sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',user:'<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',reset:'<path d="M3 12a9 9 0 1 0 9-9 9.7 9.7 0 0 0-6.7 2.8L3 8"/><path d="M3 3v5h5"/>',close:'<path d="m6 6 12 12M18 6 6 18"/>'};
function ico(k){if(k==='discord')return '<svg class="ico" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z"/></svg>';return `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[k]||iconPaths.comment}</svg>`}
function toggleMenu(){}
document.addEventListener('error', event => {
  if (event.target.matches?.('img[data-profile-avatar]')) event.target.hidden = true;
}, true);
$('closeProfile').addEventListener('click', () => profileDialog.close());
$('profileLogout').addEventListener('click', logout);
function loadLocal(key,fallback){try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}}
function saveLocal(key,value){try{localStorage.setItem(key,JSON.stringify(value))}catch{}}

const SETTINGS_KEY = 'kubo-settings-v1';
const DEFAULT_THEME = 'black';
const DEFAULT_PREFS = {glow:true,motion:true,theme:DEFAULT_THEME,mode:'dark',size:'m',sort:'Downloads',counts:true,enter:true,times:true};
const savedPrefs = loadLocal(SETTINGS_KEY, {});
// Home has a single grid layout now; older saves may still carry the list switch.
delete savedPrefs.compact;
delete savedPrefs.layout;
// The previous version used Kubo as its default and did not track theme selection separately.
let prefs = {...DEFAULT_PREFS,...savedPrefs};
if (!savedPrefs.graphiteDefault && prefs.theme === 'kubo') prefs.theme = DEFAULT_THEME;
// Graphite was the default until Black replaced it; move people who never chose another theme.
if (!savedPrefs.blackDefault && prefs.theme === 'graphite') prefs.theme = DEFAULT_THEME;
prefs.graphiteDefault = true;
prefs.blackDefault = true;
saveLocal(SETTINGS_KEY, prefs);

const THEME_GROUPS={
  Neutral:[['Black',0,0],['Graphite',220,6],['Slate',215,14],['Carbon',0,0,1],['Onyx',30,4],['Ash',40,5]],
  Cool:[['Midnight',230,45],['Ocean',205,55],['Arctic',195,35],['Steel',210,22],['Nebula',250,40],['Sapphire',222,60]],
  Warm:[['Mocha',22,25],['Ember',14,55],['Amber',36,60],['Rust',10,40],['Sand',40,28],['Copper',25,45]],
  Nature:[['Forest',145,35],['Moss',95,25],['Teal',175,45],['Mint',160,40],['Olive',70,30],['Pine',155,30]],
  Light:[['Light',0,0,'L'],['Paper',40,30,'L'],['Cloud',215,30,'L'],['Latte',28,35,'L'],['Mint Light',155,30,'L'],['Rose Light',340,40,'L'],['Lavender',265,40,'L'],['Sky',200,55,'L']],
  Vibrant:[['Plum',280,35],['Violet',265,55],['Rose',340,45],['Crimson',355,60],['Sakura',330,40],['Cyber',300,70],['Neon',120,70],['Lagoon',190,70]]
};
// Converts the HSL theme recipe to hex so that the existing color helpers keep working.
function hsl(h,s,l){s/=100;l/=100;const k=n=>(n+h/30)%12,a=s*Math.min(l,1-l),f=n=>l-a*Math.max(-1,Math.min(k(n)-3,9-k(n),1));return hex([f(0)*255,f(8)*255,f(4)*255])}
const THEMES=Object.entries(THEME_GROUPS).flatMap(([group,list])=>list.map(([name,h,s,alt])=>{
  const id=name.toLowerCase().replace(/\s+/g,'-');
  if(alt==='L')return {id,name,group,light:true,bg:name==='Light'?'#f5f5f6':hsl(h,s,96),surface:'#ffffff',surface2:name==='Light'?'#eeeef0':hsl(h,s,92.5),
    brand:name==='Light'?'#0d0d10':hsl(h,Math.max(s,40),22),brand2:name==='Light'?'#0d0d10':hsl(h,60,45),text:'#0d0d10',muted:'#64646c',on:'#ffffff'};
  const l0=alt?5:name==='Black'?0:3;
  return name==='Black'?{id,name,group,bg:'#000000',surface:'#0c0c0c',surface2:'#151515',brand:'#ffffff',brand2:'#ffffff',text:'#f1f1f1',muted:'#8a8a92',on:'#000000'}
    :{id,name,group,bg:hsl(h,s,l0),surface:hsl(h,s,l0+4),surface2:hsl(h,s,l0+7.5),brand:'#ffffff',brand2:s<8?hsl(h,8,85):hsl(h,75,70),text:'#f1f1f1',muted:'#8a8a92',on:'#000000'};
}));
function currentTheme(){return THEMES.find(x=>x.id===prefs.theme)||THEMES[0]}
function effectiveMode(){return currentTheme().light?'light':'dark'}
function rgb(hex){const h=hex.replace('#','');return [0,2,4].map(i=>parseInt(h.slice(i,i+2),16))}
function hex(c){return '#'+c.map(v=>Math.round(Math.max(0,Math.min(255,v))).toString(16).padStart(2,'0')).join('')}
function palette(t){return t}
function applyTheme(){
  const t=currentTheme(),mode=effectiveMode(),root=document.documentElement,r=root.style;
  root.dataset.theme=t.id;root.dataset.mode=mode;r.colorScheme=mode;
  ['bg','surface','surface2','brand','brand2','text','muted'].forEach(k=>r.setProperty('--'+k,t[k]));
  r.setProperty('--on-brand',t.on);setIcon(t);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content',t.bg);
}
function setTheme(id){prefs.theme=id;saveLocal(SETTINGS_KEY,prefs);applyTheme();refreshThemeViews()}
function refreshThemeViews(){if(currentPage()==='settings')refreshThemePicker()}
function applyPrefs(){
  applyTheme();
  const b=document.body.classList;
  b.toggle('no-glow',!prefs.glow);b.toggle('no-motion',!prefs.motion);
  b.toggle('no-counts',!prefs.counts);b.toggle('no-times',!prefs.times);
  document.documentElement.dataset.size=['s','m','l'].includes(prefs.size)?prefs.size:'m';
}
function setPref(key,value){prefs[key]=value;saveLocal(SETTINGS_KEY,prefs);applyPrefs()}

function switchRow(key,title,description=''){
  return `<label class="setting-row"><span class="grow"><b>${title}</b>${description?`<small>${description}</small>`:''}</span><input type="checkbox" role="switch" class="switch" ${prefs[key]?'checked':''} data-pref="${key}"></label>`;
}
function navRow(href,icon,title,description='',external=false){
  return `<a class="setting-row" href="${href}"${external?' target="_blank" rel="noopener noreferrer"':''}><span class="row-icon">${ico(icon)}</span><span class="grow"><b>${title}</b>${description?`<small>${description}</small>`:''}</span>${ico('chevron')}</a>`;
}
function settingsPage(){renderSettings()}
function logoSvg(){return `<svg class="logo" viewBox="${LOGO_VIEWBOX}" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="${LOGO_PATH}"/></svg>`}
document.querySelectorAll('svg.logo').forEach(svg=>{svg.setAttribute('viewBox',LOGO_VIEWBOX);svg.innerHTML=`<path fill="currentColor" fill-rule="evenodd" d="${LOGO_PATH}"/>`});
function setIcon(t){let l=document.querySelector('link[rel=icon]');if(!l){l=document.createElement('link');l.rel='icon';document.head.appendChild(l)}
  const [x,y,w,h]=LOGO_VIEWBOX.split(' ').map(Number),size=Math.max(w,h)*1.3,cx=x+w/2,cy=y+h/2;
  l.href='data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${cx-size/2} ${cy-size/2} ${size} ${size}"><rect x="${cx-size/2}" y="${cy-size/2}" width="${size}" height="${size}" rx="${size*.22}" fill="${t.bg}"/><path fill="${t.text}" fill-rule="evenodd" d="${LOGO_PATH}"/></svg>`)}
document.addEventListener('click', event => {
  const button = event.target.closest('button,a');
  if (!button) return;
  if (button.hasAttribute('data-close-dialog')) button.closest('dialog')?.close();
  else if (button.hasAttribute('data-login')) { if (modal.open) modal.close(); login(); }
  else if (button.dataset.loginRequired) requireLogin(button.dataset.loginRequired);
  else if (button.hasAttribute('data-back-archive')) {
    event.preventDefault();
    backArchive();
  } else if (button.dataset.page) goToPage(Number(button.dataset.page));
  else if (button.dataset.downloadOpen) openDownloads(Number(button.dataset.downloadOpen));
  else if (button.dataset.download) download(Number(button.dataset.download), Number(button.dataset.link || 0));
  else if (button.dataset.share) shareProject(Number(button.dataset.share));
  else if (button.dataset.photo) openPhoto(Number(button.dataset.photo));
  else if (button.hasAttribute('data-manage-filters')) manageFilters();
  else if (button.hasAttribute('data-project-new')) newProject();
  else if (button.dataset.projectEdit) editProject(Number(button.dataset.projectEdit));
  else if (button.dataset.projectDelete) deleteProject(Number(button.dataset.projectDelete));
  else if (button.dataset.theme) setTheme(button.dataset.theme);
  else if (button.dataset.category) updateFilters({category:button.dataset.category});
  else if (button.dataset.sort) updateFilters({sort:button.dataset.sort});
});
app.addEventListener('change', event => {
  if (event.target.dataset.pref) setPref(event.target.dataset.pref,event.target.checked);
  if (event.target.dataset.prefSelect) setPref(event.target.dataset.prefSelect,event.target.value);
});

document.addEventListener('keydown', event => {
  const slash = event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey;
  const combo = event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey);
  if (!slash && !combo) return;
  if (slash && event.target.closest('input,textarea,select,[contenteditable="true"]')) return;
  if (document.querySelector('dialog[open]')) return;
  event.preventDefault();
  openSearch();
});

function initArchive() {
  window.addEventListener('hashchange', route);
  applyPrefs();
  const knownAccount = readCache(PROFILE_CACHE);
  if (knownAccount && typeof knownAccount === 'object' && 'profile' in knownAccount) {
    profileGuessed = true;
    applyProfile(knownAccount.profile, null, true);
  } else nav();
  const knownCatalog = readCache(CATALOG_CACHE);
  if (knownCatalog?.projects && knownCatalog?.categories) {
    try { applyCatalog(knownCatalog); } catch { catalogLoaded = false; }
  }
  sessionReady = loadSession().finally(() => { sessionKnown = true; syncGuestGate(); });
  loadCatalog(true).catch(() => {});
  route();
  restoreLoginDraft();
  reportLoginResult();
  window.addEventListener('pageshow', event => {
    if (event.persisted) {
      redirectingToLogin = false;
      sessionReady = loadSession();
    }
  });
}

// Segmented controls: one thumb slides to the checked option.
function placeSegThumbs(){
  document.querySelectorAll('.seg').forEach(seg=>{
    const on=seg.querySelector('[aria-checked="true"]');
    seg.style.setProperty('--thumb-on',on?1:0);
    if(on){seg.style.setProperty('--thumb-x',on.offsetLeft+'px');seg.style.setProperty('--thumb-w',on.offsetWidth+'px')}
    if(!seg.classList.contains('seg-ready'))requestAnimationFrame(()=>seg.classList.add('seg-ready'));
  });
}
let segFrame=0;
new MutationObserver(()=>{cancelAnimationFrame(segFrame);segFrame=requestAnimationFrame(placeSegThumbs)})
  .observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-checked']});
window.addEventListener('resize',()=>requestAnimationFrame(placeSegThumbs));
placeSegThumbs();

// On phones the tab bar steps aside while the keyboard is open, instead of riding up above it.
const TYPING_FIELDS='input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]),textarea,[contenteditable="true"]';
const coarsePointer=window.matchMedia('(pointer: coarse)');
document.addEventListener('focusin',event=>{if(coarsePointer.matches&&event.target.matches?.(TYPING_FIELDS))document.body.classList.add('typing')});
document.addEventListener('focusout',()=>setTimeout(()=>{if(!document.activeElement?.matches?.(TYPING_FIELDS))document.body.classList.remove('typing')},60));
