const $=id=>document.getElementById(id),app=$('app'),modal=$('modal'),profileDialog=$('profileDialog');const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));let cats={};let categoryList=[];const cat=slug=>cats[slug]||['Other','#8a8f9e'];let entries=[];let catalogRequest=null;let catalogLoaded=false;let user = '', accountProfile = null, csrfToken = null;const fmt=n=>n.toLocaleString('en-US');
const discordInvite = 'https://discord.gg/xbPFykgEX4';

function nav() {
  $('account').innerHTML = accountProfile
    ? `<button type="button" id="profileButton" class="profile-button" data-profile-id="${esc(accountProfile.id)}" aria-label="Account" aria-haspopup="dialog" aria-controls="profileDialog">${avatarMarkup(accountProfile)}</button>`
    : '<button type="button" id="loginButton" class="login-button" aria-label="Log in with Discord" data-login>' + ico('discord') + '<span>Log in</span></button>';
  updateNotificationBadge();
  if (currentPage() === 'settings') settingsPage();
}

function setActiveTab(page) {
  const tab = page === 'chat' ? 'chat'
    : ['settings','themes','users','moderation','roles','discord'].includes(page) ? 'settings' : 'home';
  document.querySelectorAll('#tabbar a').forEach(link => {
    const on = link.dataset.tab === tab;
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

function applyProfile(profile, csrf = null) {
  accountProfile = profile;
  user = profile?.name || '';
  csrfToken = csrf;
  if (!user) {
    if (profileDialog.open && !$('profileLogout').hidden) profileDialog.close();
    $('notificationsDialog').close();
    notificationCount = 0;
  }
  nav();
  updateDiscussionAccount();
  scheduleNotifications(0);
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
  if (user) {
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
    if (['moderation','users','roles','entry','chat'].includes(currentPage())) route();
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
function art(e){let color=cat(e.c)[1];return `<svg viewBox="0 0 480 270" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><rect width="480" height="270" style="fill:var(--thumb)"/><rect x="45" y="32" width="390" height="205" rx="13" style="fill:var(--surface2);stroke:var(--line2)"/><path d="M45 62H435" style="stroke:var(--line2)"/><circle cx="62" cy="47" r="4" fill="${color}"/><text x="240" y="50" text-anchor="middle" fill="#aaa" font-size="10">KUBO / ${esc(cat(e.c)[0].toUpperCase())}</text>${Array.from({length:7},(_,i)=>`<rect x="65" y="${78+i*20}" width="${60+(i*29+e.id*11)%100}" height="5" rx="2" fill="${color}" opacity="${i===1?1:.4}"/>`).join('')}${Array.from({length:9},(_,i)=>{let h=20+(i*23+e.id*17)%100;return `<rect x="250" transform="translate(${i*18} 0)" y="${200-h}" width="11" height="${h}" rx="3" fill="${color}" opacity=".9"/>`}).join('')}</svg>`}
function author(e,interactive=false){const role=e.author?roleBadge(e.author):'';if(interactive)return `<div class="row project-author">${personButton(e.author)}${role}</div>`;const name=e.author?.name||'Former member';return `<div class="row project-author">${avatarMarkup(e.author)}<span>${esc(name)}</span>${role}</div>`}
function voteCounts(rating,downloads){const up=rating?fmt(rating.up):'–',down=rating?fmt(rating.down):'–';return `<span class="card-vote-counts" aria-label="${up} likes, ${down} dislikes${downloads==null?'':', '+fmt(downloads)+' downloads'}">${ico('up')} ${up} · ${ico('down')} ${down}${downloads==null?'':` · ↓ ${fmt(downloads)}`}</span>`}
function safeImage(url){try{const u=new URL(url);return u.protocol==='https:'?u.href:''}catch{return ''}}
function thumbMarkup(e){const src=safeImage(e.images[0]);return src?`<img src="${esc(src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`:art(e)}
function card(e){const rating=entryRating(e);return `<article style="--accent:${cat(e.c)[1]}"><a href="#/entry/${e.id}"><div class="thumb">${thumbMarkup(e)}</div><div class="body"><small class="accent">${esc(cat(e.c)[0].toUpperCase())}</small><h3>${esc(e.title)}</h3><p>${esc(e.desc)}</p>${author(e)}<div class="row foot between">${voteCounts(rating,e.downloads)}<span>${Math.floor((Date.now()-e.date)/86400000)}d ago</span></div></div></a></article>`}
function isAdmin(){return can('projects')}
function toEntry(p){return {id:p.id,c:p.category,title:p.title,desc:p.summary,text:p.text,author:p.author,version:p.version,license:p.license,links:p.links||[],images:p.images||[],downloads:p.downloads,date:Date.parse(p.date)}}
async function loadCatalog(force=false){
  if(catalogRequest&&!force)return catalogRequest;
  catalogRequest=(async()=>{
    const data=await apiGet('catalog');
    categoryList=data.categories;
    cats=Object.fromEntries(categoryList.map(c=>[c.slug,[c.name,c.color]]));
    entries=data.projects.map(toEntry);
    archiveRatings=Object.fromEntries(data.projects.map(p=>[p.id,p.rating]));
    catalogLoaded=true;
  })();
  try{await catalogRequest}catch(error){catalogRequest=null;throw error}
}
const PAGE_SIZE = 12;
const listingStates = new Map();
let listingRoute = '';
let returnToListing = null;
let previousWasEntry = false;

const SORTS = ['Newest','Oldest','Top','Downloads'];
function search() {
  return `<div class="search" id="archiveSearch">
    <label class="searchfield"><svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input id="q" type="search" aria-label="Search the archive" placeholder="Search the archive…"><kbd aria-hidden="true">/</kbd></label>
    <div class="filters">
      <div class="chip-row"><div class="chips" id="filter" role="radiogroup" aria-label="Category"></div></div>
      <div class="list-tools">
        <div class="seg" id="sort" role="radiogroup" aria-label="Sort by">${SORTS.map(s => `<button type="button" role="radio" data-sort="${s}">${s}</button>`).join('')}</div>
        <div class="seg seg-icon" id="layoutSwitch" role="radiogroup" aria-label="Layout">
          <button type="button" role="radio" data-layout="grid" aria-label="Grid view">${ico('grid')}</button><button type="button" role="radio" data-layout="list" aria-label="List view">${ico('list')}</button>
        </div>
      </div>
    </div>
  </div>`;
}
function filterChips(state) {
  const count = slug => slug === 'all' ? entries.length : entries.filter(e => e.c === slug).length;
  return [['all','All'], ...Object.keys(cats).map(k => [k, cats[k][0]])].map(([slug, name]) =>
    `<button type="button" class="chip" role="radio" aria-checked="${state.category === slug}" data-category="${esc(slug)}">${esc(name)}<span class="chip-count">${catalogLoaded ? count(slug) : ''}</span></button>`).join('');
}
function markSegment(container, attr, value) {
  container?.querySelectorAll(`[data-${attr}]`).forEach(b => b.setAttribute('aria-checked', String(b.dataset[attr] === value)));
}
function refreshFilters() {
  const chips = $('filter');
  if (!chips) return;
  const state = listingStates.get(listingRoute);
  if (state.category !== 'all' && !cats[state.category]) state.category = 'all';
  chips.innerHTML = filterChips(state);
  markSegment($('sort'), 'sort', state.sort);
  markSegment($('layoutSwitch'), 'layout', prefs.layout);
  const row = $('archiveSearch').querySelector('.chip-row');
  const button = row.querySelector('[data-manage-filters]');
  if (isOwner() && !button) row.insertAdjacentHTML('beforeend', `<button type="button" class="chip manage-filters" data-manage-filters>${ico('pencil')}Filters</button>`);
  else if (!isOwner() && button) button.remove();
}
function updateFilters(change = {}) {
  const state = listingStates.get(listingRoute);
  listingStates.set(listingRoute, {...state, q:$('q').value, ...change, page:1});
  refreshFilters();
  grid();
}
function syncAddButton() {
  const hero = app.querySelector('.hero');
  if (!hero) return;
  const button = hero.querySelector('[data-project-new]');
  if (isAdmin() && !button) hero.insertAdjacentHTML('beforeend', `<button type="button" class="white add-project" data-project-new>${ico('plus')}Add project</button>`);
  else if (!isAdmin() && button) button.remove();
}
function grid() {
  syncAddButton();
  const state = listingStates.get(listingRoute);
  const query = state.q.trim().toLowerCase();
  const list = entries.filter(e =>
    (state.category === 'all' || state.category === e.c) &&
    [e.title,e.desc,e.author?.name||''].join(' ').toLowerCase().includes(query)
  );
  const sorters = {
    Newest:(a,b) => b.date - a.date,
    Oldest:(a,b) => a.date - b.date,
    Top:(a,b) => entryScore(b) - entryScore(a),
    Downloads:(a,b) => b.downloads - a.downloads
  };
  list.sort(sorters[state.sort]);
  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  state.page = Math.min(state.page, pages);
  const offset = (state.page - 1) * PAGE_SIZE;
  const visible = list.slice(offset, offset + PAGE_SIZE);
  $('grid').classList.toggle('bento', state.page === 1 && !query && visible.length > 2);
  const counter = $('archiveCount');
  if (counter) counter.textContent = catalogLoaded ? `Archive · ${fmt(entries.length)} ${entries.length === 1 ? 'entry' : 'entries'}` : 'Archive';
  $('grid').innerHTML = visible.map(card).join('') ||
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
  $('archiveSearch').scrollIntoView({block:'start'});
}
function showListing(route) {
  listingRoute = route;
  if (!listingStates.has(route)) {
    const category = route && route !== 'all' ? route : 'all';
    listingStates.set(route, {q:'',category,sort:SORTS.includes(prefs.sort) ? prefs.sort : 'Newest',page:1});
  }
  const title = route
    ? esc(cats[route]?.[0] || ({all:'All uploads'})[route] || 'Archive')
    : 'Welcome to <em>Kubo Archive</em>';
  const subtitle = route
    ? 'Browse original community contributions.'
    : 'An independent archive for open-source projects, tools and security research.';
  const addButton = isAdmin() ? `<button type="button" class="white add-project" data-project-new>${ico('plus')}Add project</button>` : '';
  app.innerHTML = `<div class="hero"><div class="eyebrow"><span class="dot" aria-hidden="true"></span><span id="archiveCount">Archive</span></div><h1>${title}</h1><p>${subtitle}</p>${addButton}</div>${search()}
    <p id="pageStatus" class="sr-only" role="status"></p>
    <div class="grid" id="grid" role="region" aria-label="Archive results" tabindex="-1"></div>
    <div class="pagination" id="pagination" role="navigation" aria-label="Archive pages"></div>`;
  $('q').value = listingStates.get(route).q;
  refreshFilters();
  grid();
  loadArchiveRatings();
}
document.addEventListener('click', event => {
  if (event.target.closest('a[href^="#/entry/"]') && $('q')) {
    returnToListing = {hash:location.hash || '#/', scroll:window.scrollY};
  }
});
function backArchive() {
  location.hash = returnToListing?.hash || '#/';
}
async function detail(id, focus){
  const signal=activePage.signal;
  await sessionReady;
  if(signal.aborted)return;
  if(!catalogLoaded){
    app.innerHTML=`<div class="detail">${skeleton(3)}</div>`;
    try{await loadCatalog()}catch(error){if(!signal.aborted){app.innerHTML='<div class="detail"><div class="panel" id="entryError"></div></div>';pageError($('entryError'),error,route)}return}
    if(signal.aborted)return;
  }
  const e=entries.find(e=>e.id===id);
  if(!e){app.innerHTML='<div class="detail"><p><a href="#/" data-back-archive>← Back to archive</a></p><div class="panel"><h2>Project not found</h2><p>It may have been removed.</p></div></div>';return}
  const manage=isAdmin()?`<div class="row"><button type="button" class="icon-button" data-project-edit="${e.id}" aria-label="Edit project">${ico('pencil')}</button><button type="button" class="icon-button danger" data-project-delete="${e.id}" aria-label="Delete project">${ico('trash')}</button></div>`:'';
  const photos=e.images.map(safeImage).filter(Boolean);
  const gallery=photos.length?`<div class="project-gallery${photos.length===1?' single':''}" role="group" aria-label="Photos">${photos.map((src,i)=>`<button type="button" data-photo="${i}" aria-label="Open photo ${i+1}"><img src="${esc(src)}" alt="" loading="${i?'lazy':'eager'}" decoding="async" referrerpolicy="no-referrer"></button>`).join('')}</div>`:'';
  const files=e.links.length;
  const downloadButton=!files?'':accountProfile?`<button type="button" class="white download-open" data-download-open="${id}" aria-haspopup="dialog">${ico('download')}<span>Download</span><span class="file-count">${files} ${files===1?'file':'files'}</span></button>`
    :`<button type="button" class="white download-open download-locked" data-login-required="download files">${ico('discord')}<span>Log in to download</span><span class="file-count">${files} ${files===1?'file':'files'}</span></button>`;
  app.innerHTML=`<div class="detail"><p><a href="#/" data-back-archive>← Back to archive</a></p>
  ${gallery}
  <div class="panel project-head"><span class="tag" style="--accent:${cat(e.c)[1]}">${esc(cat(e.c)[0])}</span><h1>${esc(e.title)}</h1><p class="project-summary">${esc(e.desc)}</p>${author(e,true)}
    ${downloadButton}
    <div class="row between project-actions"><div class="row">${voteControls(entryRating(e),'post',id,'Project rating')}<span class="download-count" aria-label="${fmt(e.downloads)} downloads">↓ <b data-download-count>${fmt(e.downloads)}</b></span></div>${manage}</div></div>
  <div class="panel"><h2>Description</h2><p class="content-text">${esc(e.text)}</p></div>
  ${commentSection(id)}</div>`;
  mountComments(id, focus)}
function openPhoto(index){
  const e=entries.find(e=>e.id===+location.hash.split('/')[2]);const src=safeImage(e?.images[index]);if(!src)return;
  $('modalBody').innerHTML=`<img class="photo-view" src="${esc(src)}" alt="" referrerpolicy="no-referrer">`;modal.showModal();
}
function fileType(url){try{const ext=new URL(url).pathname.split('/').pop().split('.').slice(1).pop();return ext&&/^[a-z0-9]{1,5}$/i.test(ext)?ext.toUpperCase():'LINK'}catch{return 'LINK'}}
function fileSize(n){if(n==null||n==='')return '';n=Number(n);const u=['B','KB','MB','GB'];let i=0;while(n>=1024&&i<3){n/=1024;i++}return `${n<10&&i?n.toFixed(1):Math.round(n)} ${u[i]}`}
function storedFile(url){try{return /\/storage\/v1\/object\/public\/project-files\//.test(new URL(url).pathname)}catch{return false}}
function storedName(url){try{const u=new URL(url);return u.searchParams.get('download')||decodeURIComponent(u.pathname.split('/').pop())}catch{return ''}}
function openDownloads(id){
  const e=entries.find(e=>e.id===id);if(!e)return;
  if(!accountProfile)return requireLogin('download files');
  $('downloadTitle').textContent=`Download ${e.title}`;
  $('downloadSub').textContent=`${e.links.length} ${e.links.length===1?'file':'files'} · ${fmt(e.downloads)} downloads`;
  $('downloadFiles').innerHTML=e.links.map((link,i)=>{let host='';try{host=storedFile(link.url)?['Kubo Archive',fileSize(link.size)].filter(Boolean).join(' · '):new URL(link.url).hostname}catch{}
    return `<div class="download-file"><span class="file-type" aria-hidden="true">${esc(fileType(link.url))}</span><span class="file-info"><b>${esc(link.label)}</b><small>${esc(host)}</small></span><button type="button" class="white file-get" data-download="${id}" data-link="${i}" aria-label="Download ${esc(link.label)}">${ico('download')}</button></div>`}).join('');
  $('downloadDialog').showModal();
}
async function download(id,link=0){
  const e=entries.find(e=>e.id===id);if(!e)return;
  if(!accountProfile){$('downloadDialog').close();return requireLogin('download files')}
  const tab=window.open('','_blank');
  try{
    const {url}=await apiGet('download',{id,link});
    e.downloads++;
    const count=app.querySelector('[data-download-count]');if(count)count.textContent=fmt(e.downloads);
    if($('downloadDialog').open)$('downloadSub').textContent=`${e.links.length} ${e.links.length===1?'file':'files'} · ${fmt(e.downloads)} downloads`;
    if(tab){tab.opener=null;tab.location.href=url}else location.href=url;
  }catch(error){tab?.close();if(error.status===401){$('downloadDialog').close();if(accountProfile)applyProfile(null);requireLogin('download files')}else showToast(error.message,true)}
}
const MAX_PHOTOS=8,MAX_FILES=10,MAX_FILE=50*1024*1024,PHOTO_TYPES=['image/png','image/jpeg','image/webp','image/gif'];
function photoTile(url){return `<div class="pf-photo" data-image-row><img src="${esc(url)}" alt="" referrerpolicy="no-referrer"><input type="hidden" name="image_url" value="${esc(url)}"><span class="pf-cover-tag">Cover</span><button type="button" class="pf-remove" data-remove-row aria-label="Remove photo">${ico('close')}</button></div>`}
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
  <section class="pf-section"><h3 class="pf-title"><span class="pf-num">4</span>Downloads<small>upload a file or paste a link</small></h3>
    <div class="pf-files" data-link-list>${(e.links||[]).map(fileRow).join('')}</div>
    <div class="pf-add-row"><label class="pf-add">${ico('upload')}<span><b>Upload file</b><small>up to 50 MB</small></span><input type="file" multiple data-upload-file hidden></label>
      <button type="button" class="pf-add" data-add-link>${ico('link')}<span><b>Add link</b><small>any https:// URL</small></span></button></div></section>
  <p class="pf-note">Only share your own projects or ones you have permission to distribute.</p></div>`;
}
function projectPayload(form){
  if($('actionFields').querySelector('[data-uploading]'))throw new ApiError(400,'Wait for the uploads to finish.');
  const payload=Object.fromEntries(['title','category','summary','text'].map(k=>[k,form.get(k)||'']));
  const labels=form.getAll('link_label'),urls=form.getAll('link_url'),sizes=form.getAll('link_size');
  payload.links=urls.map((url,i)=>{const link={label:(labels[i]||'').trim()||'Download',url:url.trim()};if(sizes[i]!=='')link.size=Number(sizes[i]);return link}).filter(link=>link.url);
  if(!payload.links.length)throw new ApiError(400,'Add at least one file or link people can download.');
  payload.images=form.getAll('image_url').map(url=>url.trim()).filter(Boolean);
  return payload;
}
function uploadingRow(name,photo){
  return photo?`<div class="pf-photo pf-busy" data-uploading><span class="spinner" aria-hidden="true"></span><small>Uploading…</small></div>`
    :`<div class="pf-file" data-uploading><span class="file-type" aria-hidden="true">${ico('upload')}</span><div class="pf-file-main"><b class="pf-file-name">${esc(name)}</b><span class="progress"><i></i></span></div><small class="pf-percent">0%</small></div>`;
}
// Phone photos are often over the 4 MB limit: scale them down in the browser first.
async function preparePhoto(file){
  if(file.type==='image/gif')return file;
  let bitmap;try{bitmap=await createImageBitmap(file)}catch{return file}
  const scale=Math.min(1,2400/Math.max(bitmap.width,bitmap.height));
  if(scale===1&&file.size<=3.5*1024*1024&&PHOTO_TYPES.includes(file.type)){bitmap.close?.();return file}
  const canvas=document.createElement('canvas');canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
  canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close?.();
  const blob=await new Promise(done=>canvas.toBlob(done,'image/webp',.86));
  if(blob&&blob.type==='image/webp')return blob;
  return await new Promise(done=>canvas.toBlob(done,'image/jpeg',.86))||file;
}
async function uploadPhoto(file,list){
  const add=list.querySelector('[data-add-photo]');
  add.insertAdjacentHTML('beforebegin',uploadingRow(file.name,true));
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
function sendFile(url,file,progress){
  return new Promise((resolve,reject)=>{
    const request=new XMLHttpRequest();
    request.open('PUT',url);
    request.setRequestHeader('x-upsert','false');
    request.upload.onprogress=event=>{if(event.lengthComputable)progress(event.loaded/event.total)};
    request.onload=()=>request.status>=200&&request.status<300?resolve():reject(new ApiError(request.status,request.status===413?'This file is over the storage size limit.':'The upload failed. Please try again.'));
    request.onerror=()=>reject(new ApiError(503,'The upload failed. Check your connection.'));
    const body=new FormData();body.append('cacheControl','3600');body.append('',file);
    request.send(body);
  });
}
async function uploadFile(file,list){
  if(file.size>MAX_FILE){showToast(`${file.name} is over 50 MB. Upload it elsewhere and add a link.`,true);return}
  if(!file.size){showToast(`${file.name} is empty.`,true);return}
  list.insertAdjacentHTML('beforeend',uploadingRow(file.name,false));
  const row=list.lastElementChild;
  try{
    await sessionReady;
    const ticket=await responseData(await apiFetch(apiUrl('file_upload'),{method:'POST',headers:{'Content-Type':'application/json','X-Kubo-CSRF':csrfToken},body:JSON.stringify({name:file.name,size:file.size})},20000));
    await sendFile(ticket.uploadUrl,file,share=>{const p=Math.round(share*100);row.querySelector('.progress i').style.width=p+'%';row.querySelector('.pf-percent').textContent=p+'%'});
    const label=file.name.replace(/\.[^.]{1,8}$/,'').slice(0,40)||'Download';
    row.outerHTML=fileRow({label,url:ticket.url,size:file.size});
  }catch(error){row.remove();showToast(error.message,true)}
}
$('actionFields').addEventListener('click',event=>{
  const button=event.target.closest('button');if(!button)return;
  if(button.hasAttribute('data-add-link')){const list=$('actionFields').querySelector('[data-link-list]');if(list.children.length<MAX_FILES){list.insertAdjacentHTML('beforeend',fileRow({label:'Download',url:''}));list.lastElementChild.querySelector('input[name="link_url"]').focus()}else showToast(`Up to ${MAX_FILES} downloads.`,true)}
  else if(button.hasAttribute('data-remove-row'))button.closest('[data-link-row],[data-image-row]').remove();
});
$('actionFields').addEventListener('change',async event=>{
  const input=event.target;
  if(input.matches('[data-upload-image]')&&input.files.length){
    const list=$('actionFields').querySelector('[data-image-list]');const files=[...input.files];input.value='';
    const room=MAX_PHOTOS-list.querySelectorAll('[data-image-row],[data-uploading]').length;
    if(files.length>room)showToast(`Up to ${MAX_PHOTOS} photos.`,true);
    for(const file of files.slice(0,Math.max(0,room)))await uploadPhoto(file,list);
  }else if(input.matches('[data-upload-file]')&&input.files.length){
    const list=$('actionFields').querySelector('[data-link-list]');const files=[...input.files];input.value='';
    const room=MAX_FILES-list.children.length;
    if(files.length>room)showToast(`Up to ${MAX_FILES} downloads.`,true);
    await Promise.all(files.slice(0,Math.max(0,room)).map(file=>uploadFile(file,list)));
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
  for (const id of ['downloadDialog','themesDialog']) $(id).close();
  const restoreScroll = previousWasEntry && returnToListing?.hash === (location.hash || '#/');
  if (page === 'entry') detail(+id, +focus || null);
  else if (page === 'chat') chat(+id || null);
  else if (['community','post','organizations'].includes(page)) { location.replace('#/'); return; }
  else if (page === 'users') showUsers();
  else if (page === 'moderation') showModeration();
  else if (page === 'roles') showRoles();
  else if (page === 'settings') settingsPage();
  else if (page === 'themes') themesPage();
  else if (page === 'discord') app.innerHTML = `<div class="detail panel"><h2>Discord</h2><a class="row" href="${discordInvite}" target="_blank" rel="noopener noreferrer">${ico('discord')} Open the Kubo Archive server</a></div>`;
  else showListing(page);
  previousWasEntry = page === 'entry';
  app.classList.remove('route-in'); void app.offsetWidth; app.classList.add('route-in');
  window.scrollTo(0, restoreScroll ? returnToListing.scroll : 0);
}
const iconPaths={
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
  up:'<path d="M7 10v11"/><path d="M15 5.9 14 10h5.8a2 2 0 0 1 1.9 2.6l-2.3 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.8a2 2 0 0 0 1.8-1.1L12 2a3.1 3.1 0 0 1 3 3.9Z"/>',
  down:'<path d="M17 14V3"/><path d="M9 18.1 10 14H4.2a2 2 0 0 1-1.9-2.6l2.3-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.8a2 2 0 0 0-1.8 1.1L12 22a3.1 3.1 0 0 1-3-3.9Z"/>',
  reply:'<path d="m10 6-6 6 6 6M4 12h11a5 5 0 0 1 5 5v2"/>',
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
const DEFAULT_THEME = 'graphite';
const DEFAULT_PREFS = {glow:true,motion:true,theme:DEFAULT_THEME,mode:'dark',layout:'grid',size:'m',sort:'Newest',counts:true,enter:true,times:true};
const savedPrefs = loadLocal(SETTINGS_KEY, {});
// "Compact cards" became the list layout on Home.
if (savedPrefs.compact && !savedPrefs.layout) savedPrefs.layout = 'list';
delete savedPrefs.compact;
// The previous version used Kubo as its default and did not track theme selection separately.
let prefs = {...DEFAULT_PREFS,...savedPrefs};
if (!savedPrefs.graphiteDefault && prefs.theme === 'kubo') prefs.theme = DEFAULT_THEME;
prefs.graphiteDefault = true;
saveLocal(SETTINGS_KEY, prefs);

const THEMES=[
{id:'kubo',name:'Kubo',bg:'#101433',surface:'#182050',surface2:'#1e2860',brand:'#5b7cff',brand2:'#b45cff',text:'#f4f6ff',muted:'#9fa8e0',on:'#fff'},
{id:'grape',name:'Grape',bg:'#1a0a2e',surface:'#2a1248',surface2:'#341a5a',brand:'#c04cff',brand2:'#ff4fd8',text:'#fbf3ff',muted:'#c4a3e6',on:'#fff'},
{id:'ocean',name:'Ocean',bg:'#06172b',surface:'#0c2742',surface2:'#12334f',brand:'#1ea7ff',brand2:'#2ef2c8',text:'#effaff',muted:'#8fc3dd',on:'#03121f'},
{id:'emerald',name:'Emerald',bg:'#05201a',surface:'#0b2f27',surface2:'#113a31',brand:'#17d98a',brand2:'#c8f230',text:'#f0fff7',muted:'#92cdb5',on:'#04170f'},
{id:'sunset',name:'Sunset',bg:'#260f10',surface:'#391a1a',surface2:'#452121',brand:'#ff6a3d',brand2:'#ffc233',text:'#fff5ee',muted:'#dba99a',on:'#2a0d05'},
{id:'rose',name:'Rose',bg:'#270c1f',surface:'#3b1431',surface2:'#491a3c',brand:'#ff4fa3',brand2:'#ff9f6b',text:'#fff0f7',muted:'#e0a3c2',on:'#2b0618'},
{id:'neon',name:'Neon',bg:'#04060d',surface:'#0c1020',surface2:'#121830',brand:'#00f0ff',brand2:'#ff2bd6',text:'#eefcff',muted:'#7fb3c4',on:'#02131a'},
{id:'classic',name:'Classic',bg:'#1b1c21',surface:'#23242a',surface2:'#25262c',brand:'#a5a8ff',brand2:'#83aaff',text:'#f5f5f7',muted:'#96979f',on:'#202126'},
{id:'midnight',name:'Midnight',bg:'#05070f',surface:'#0d1220',surface2:'#131a2e',brand:'#6ea8ff',brand2:'#8a7dff',text:'#eef3ff',muted:'#8d9bc0',on:'#04101f'},
{id:'crimson',name:'Crimson',bg:'#1c0709',surface:'#2c0d11',surface2:'#38131a',brand:'#ff3b4e',brand2:'#ff8a5c',text:'#fff1f1',muted:'#d49a9f',on:'#fff'},
{id:'gold',name:'Gold',bg:'#1a1405',surface:'#2a200a',surface2:'#352910',brand:'#ffc83a',brand2:'#ff9a2e',text:'#fffaee',muted:'#d4be85',on:'#231800'},
{id:'mint',name:'Mint',bg:'#061c1c',surface:'#0c2a2a',surface2:'#123636',brand:'#4df0d6',brand2:'#5cb8ff',text:'#effffd',muted:'#8fcfc6',on:'#03171a'},
{id:'lavender',name:'Lavender',bg:'#17142b',surface:'#221e3d',surface2:'#2b2650',brand:'#a99bff',brand2:'#ff9bd6',text:'#f6f3ff',muted:'#b3accf',on:'#170f33'},
{id:'forest',name:'Forest',bg:'#0b1a0d',surface:'#132a16',surface2:'#1a351d',brand:'#7fcf5a',brand2:'#e6c94a',text:'#f1fff2',muted:'#9cc7a0',on:'#06160a'},
{id:'graphite',name:'Graphite',bg:'#121214',surface:'#1b1b1f',surface2:'#232329',brand:'#e4e4ea',brand2:'#9aa0b5',text:'#f6f6f8',muted:'#a7a7b1',on:'#121214'},
{id:'cyber',name:'Cyber',bg:'#0e0a1f',surface:'#191233',surface2:'#211844',brand:'#fcee09',brand2:'#ff2a6d',text:'#fffde8',muted:'#b6a9d8',on:'#1a1500'},
{id:'aurora',name:'Aurora',bg:'#08162a',surface:'#0f2440',surface2:'#16304f',brand:'#3ef0a0',brand2:'#7a6bff',text:'#eefff8',muted:'#8fc2c9',on:'#03150f'},
{id:'coffee',name:'Coffee',bg:'#1a110c',surface:'#2a1c14',surface2:'#35241a',brand:'#d6a273',brand2:'#f0cf9a',text:'#fbf2e8',muted:'#c4a68b',on:'#20130a'},
{id:'dracula',name:'Dracula',bg:'#1e1f29',surface:'#282a36',surface2:'#303243',brand:'#bd93f9',brand2:'#ff79c6',text:'#f8f8f2',muted:'#a3a7c7',on:'#1e1f29'},
{id:'nord',name:'Nord',bg:'#1f2430',surface:'#2a3142',surface2:'#323b4f',brand:'#88c0d0',brand2:'#81a1c1',text:'#eceff4',muted:'#9aa8c0',on:'#1b2230'}];
const systemLight = window.matchMedia('(prefers-color-scheme: light)');
systemLight.addEventListener?.('change', () => { if (prefs.mode === 'system') { applyTheme(); refreshThemeViews(); } });
function currentTheme(){return THEMES.find(x=>x.id===prefs.theme)||THEMES.find(x=>x.id===DEFAULT_THEME)}
function effectiveMode(){return prefs.mode==='system'?(systemLight.matches?'light':'dark'):prefs.mode==='light'?'light':'dark'}
function modeLabel(){return prefs.mode==='system'?'System':effectiveMode()==='light'?'Light':'Dark'}
function rgb(hex){const h=hex.replace('#','');return [0,2,4].map(i=>parseInt(h.slice(i,i+2),16))}
function hex(c){return '#'+c.map(v=>Math.round(Math.max(0,Math.min(255,v))).toString(16).padStart(2,'0')).join('')}
function mix(a,b,t){const x=rgb(a),y=rgb(b);return hex(x.map((v,i)=>v+(y[i]-v)*t))}
function luminance(c){return rgb(c).map(v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4}).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0)}
function contrast(a,b){const [x,y]=[luminance(a),luminance(b)].sort((m,n)=>n-m);return (x+.05)/(y+.05)}
function deepen(c,bg,min){let out=c;for(let t=.05;contrast(out,bg)<min&&t<=1;t+=.05)out=mix(c,'#000000',t);return out}
// Each theme is drawn for dark mode; its light version keeps the theme's hues on a pale ground.
function palette(t,mode=effectiveMode()){
  if(mode!=='light')return t;
  const bg=mix('#f6f6f8',t.brand,.06),surface='#ffffff',surface2=mix('#eeeef2',t.brand,.1);
  // Near-grey accents (Graphite, Classic) turn almost black so buttons keep their weight on white.
  const grey=c=>{const v=rgb(c);return Math.max(...v)-Math.min(...v)<40};
  const brand=grey(t.brand)?mix(t.brand,'#000000',.86):deepen(t.brand,'#ffffff',4.5),brand2=grey(t.brand2)?mix(t.brand2,'#000000',.6):deepen(t.brand2,'#ffffff',3);
  return {...t,bg,surface,surface2,brand,brand2,text:mix('#14141a',t.bg,.3),muted:deepen(mix('#5c5c66',t.brand,.15),bg,4.6),on:contrast('#ffffff',brand)>=4.5?'#ffffff':'#111111'};
}
function applyTheme(){
  const t=currentTheme(),mode=effectiveMode(),p=palette(t,mode),root=document.documentElement,r=root.style;
  root.dataset.theme=t.id;root.dataset.mode=mode;r.colorScheme=mode;
  ['bg','surface','surface2','brand','brand2','text','muted'].forEach(k=>r.setProperty('--'+k,p[k]));
  r.setProperty('--on-brand',p.on);setIcon(p);
}
function setTheme(id){
  prefs.theme=id;saveLocal(SETTINGS_KEY,prefs);applyTheme();refreshThemeViews();
  if($('themesDialog').open)setTimeout(()=>$('themesDialog').close(),180);
}
function setMode(mode){prefs.mode=mode;saveLocal(SETTINGS_KEY,prefs);applyTheme();refreshThemeViews()}
function miniWindow(t,mode){
  const p=palette(t,mode);
  return `<span class="mini" style="--m-bg:${p.bg};--m-surface:${p.surface};--m-s2:${p.surface2};--m-text:${p.text};--m-muted:${p.muted};--m-brand:${p.brand};--m-brand2:${p.brand2}">
    <span class="m-top"><i class="m-logo"></i><b class="m-line" style="width:34%"></b><i class="m-pill"></i></span>
    <span class="m-hero"><b class="m-line m-h1"></b><b class="m-line m-accent"></b></span>
    <span class="m-cards"><span class="m-card">${[60,32,86,46,70].map(h=>`<i style="height:${h}%"></i>`).join('')}</span><span class="m-card m-card-2">${[40,76,56].map(h=>`<i style="height:${h}%"></i>`).join('')}</span></span>
    <span class="m-tab"><i class="on"></i><i></i><i></i></span></span>`;
}
function themeCard(t){
  const on=currentTheme().id===t.id;
  return `<button type="button" role="radio" aria-checked="${on}" aria-label="${t.name} theme" class="theme-card${on?' on':''}" data-t="${t.id}">${miniWindow(t,effectiveMode())}<span class="t-row"><span class="t-name">${t.name}</span><span class="t-check" aria-hidden="true">✓</span></span></button>`;
}
function openThemes(){
  $('themesSub').textContent=`${THEMES.length} themes · previews in ${effectiveMode()} mode`;
  $('themeGrid').innerHTML=THEMES.map(themeCard).join('');
  $('themesDialog').showModal();
  $('themeGrid').querySelector('[aria-checked="true"]')?.focus();
}
function refreshThemeViews(){
  if($('themesDialog').open){
    $('themeGrid').querySelectorAll('.theme-card').forEach(b=>{const on=b.dataset.t===currentTheme().id;b.classList.toggle('on',on);b.setAttribute('aria-checked',String(on))});
  }
  const page=currentPage();
  if(page==='themes')themesPage();
  else if(page==='settings')settingsPage();
}
function applyPrefs(){
  applyTheme();
  const b=document.body.classList;
  b.toggle('no-glow',!prefs.glow);b.toggle('no-motion',!prefs.motion);b.toggle('layout-list',prefs.layout==='list');
  b.toggle('no-counts',!prefs.counts);b.toggle('no-times',!prefs.times);
  document.documentElement.dataset.size=['s','m','l'].includes(prefs.size)?prefs.size:'m';
}
function setPref(key,value){prefs[key]=value;saveLocal(SETTINGS_KEY,prefs);applyPrefs()}
function setLayout(layout){setPref('layout',layout);markSegment($('layoutSwitch'),'layout',layout)}

function switchRow(key,title,description=''){
  return `<label class="setting-row"><span class="grow"><b>${title}</b>${description?`<small>${description}</small>`:''}</span><input type="checkbox" role="switch" class="switch" ${prefs[key]?'checked':''} data-pref="${key}"></label>`;
}
function navRow(href,icon,title,description='',external=false){
  return `<a class="setting-row" href="${href}"${external?' target="_blank" rel="noopener noreferrer"':''}><span class="row-icon">${ico(icon)}</span><span class="grow"><b>${title}</b>${description?`<small>${description}</small>`:''}</span>${ico('chevron')}</a>`;
}
function settingsPage(){
  const p=accountProfile,t=currentTheme(),pal=palette(t);
  const account=p
    ?`<button type="button" class="setting-row settings-account" data-profile-id="${esc(p.id)}">${avatarMarkup(p)}<span class="grow"><b>${esc(p.name)}</b><span>${roleBadge(p)}</span></span>${ico('chevron')}</button>`
    :`<button type="button" class="discord-login" data-login>${ico('discord')} Log in with Discord</button>`;
  const community=[
    can('users')?navRow('#/users','users','Users'):'',
    can('reports')?navRow('#/moderation','moderation','Moderation'):'',
    isOwner()?navRow('#/roles','key','Roles'):'',
    navRow(discordInvite,'discord','Discord server','',true)
  ].join('');
  app.innerHTML=`<div class="detail settings-page"><h1>Settings</h1>
  <div class="settings-list account-card">${account}</div>
  <section class="settings-group" aria-labelledby="setLook"><h2 class="section-title" id="setLook">Appearance</h2><div class="settings-list">
    <a class="setting-row" href="#/themes"><span class="grow"><b>Themes</b><small>${esc(t.name)} · ${modeLabel()}</small></span><span class="theme-dots" aria-hidden="true">${[pal.brand,pal.surface2,pal.text].map(c=>`<i style="background:${c}"></i>`).join('')}</span>${ico('chevron')}</a>
    <div class="setting-row"><span class="grow"><b id="sizeLabel">Text size</b></span><div class="seg" role="radiogroup" aria-labelledby="sizeLabel">${[['s','Small',13],['m','Medium',15],['l','Large',18]].map(([v,l,px])=>`<button type="button" role="radio" aria-checked="${prefs.size===v}" aria-label="${l}" data-size="${v}" style="font-size:${px}px">A</button>`).join('')}</div></div>
    ${switchRow('glow','Glow effects')}
    ${switchRow('motion','Animations')}
  </div></section>
  <section class="settings-group" aria-labelledby="setGeneral"><h2 class="section-title" id="setGeneral">General</h2><div class="settings-list">
    <label class="setting-row"><span class="grow"><b>Default sort</b></span><select data-pref-select="sort" aria-label="Default sort">${SORTS.map(o=>`<option ${prefs.sort===o?'selected':''}>${o}</option>`).join('')}</select></label>
    ${switchRow('counts','Vote counts on cards')}
    ${switchRow('enter','Send with Enter')}
    ${switchRow('times','Message times')}
  </div></section>
  <section class="settings-group" aria-labelledby="setCommunity"><h2 class="section-title" id="setCommunity">Community</h2><div class="settings-list">${community}</div></section>
  <button type="button" class="settings-reset" data-reset-settings>${ico('reset')} Reset settings</button></div>`;
}
function themesPage(){
  const t=currentTheme(),mode=effectiveMode(),pal=palette(t,mode),system=prefs.mode==='system';
  app.innerHTML=`<div class="detail settings-page"><p><a href="#/settings" class="back-link">← Settings</a></p><h1>Themes</h1>
  <section class="settings-group" aria-labelledby="modeTitle"><h2 class="section-title" id="modeTitle">Mode</h2>
    <div class="modes" role="radiogroup" aria-labelledby="modeTitle">${['dark','light'].map(m=>`<button type="button" class="mode-tile" role="radio" aria-checked="${mode===m}" data-mode="${m}" ${system?'disabled':''}><span class="mini-slot">${miniWindow(t,m)}</span><span class="mode-label">${ico(m==='dark'?'moon':'sun')}${m==='dark'?'Dark':'Light'}</span></button>`).join('')}</div>
    <div class="settings-list"><label class="setting-row"><span class="grow"><b>Match system</b><small>Follow your device's dark or light setting</small></span><input type="checkbox" role="switch" class="switch" data-mode-system ${system?'checked':''}></label></div>
  </section>
  <section class="settings-group" aria-labelledby="themeTitle"><h2 class="section-title" id="themeTitle">Theme</h2>
    <div class="current-theme"><span class="mini-slot lg">${miniWindow(t,mode)}</span>
      <div class="current-info"><div><b class="current-name">${esc(t.name)}</b><small>${THEMES.length} themes available</small></div>
        <div class="palette" aria-hidden="true">${[pal.bg,pal.surface2,pal.brand,pal.brand2,pal.text].map(c=>`<i style="background:${c}"></i>`).join('')}</div>
        <button type="button" class="white" data-open-themes aria-haspopup="dialog">${ico('grid')} Browse themes</button></div></div>
  </section></div>`;
}
// Cube logo: K on the top face, KU on the left, BO on the right. Letters are drawn on a flat
// 44x100 grid per letter and projected onto each face of an isometric cube (faces are 100x100).
const LOGO_LETTERS={
  K:'<path d="M0 0H14V40L29 0H44L27 50L44 100H29L14 60V100H0Z"/>',
  U:'<path d="M0 0H14V86H30V0H44V100H0Z"/>',
  B:'<path fill-rule="evenodd" d="M0 0H36L44 8V42L38 50L44 58V92L36 100H0ZM14 14V40H30V14ZM14 60V86H30V60Z"/>',
  O:'<path fill-rule="evenodd" d="M0 0H44V100H0ZM14 14V86H30V14Z"/>'
};
const LOGO_FACES={top:'matrix(.866 -.5 .866 .5 0 50)',left:'matrix(.866 .5 0 1 0 50)',right:'matrix(.866 -.5 0 1 86.6 100)'};
function face(name,letters,fill){
  const inner=letters.length===1
    ?'<path d="M0 0H24V40L64 0H100L52 50L100 100H64L24 60V100H0Z"/>'
    :`${LOGO_LETTERS[letters[0]]}<g transform="translate(56 0)">${LOGO_LETTERS[letters[1]]}</g>`;
  return `<g transform="${LOGO_FACES[name]}"><g transform="translate(5 5) scale(.9)" style="fill:${fill}">${inner}</g></g>`;
}
function logoMarkup(top,left,right){return face('top','K',top)+face('left','KU',left)+face('right','BO',right)}
$('kpaths').innerHTML=logoMarkup('var(--text)','var(--text)','var(--text)');
function setIcon(t){let l=document.querySelector('link[rel=icon]');if(!l){l=document.createElement('link');l.rel='icon';document.head.appendChild(l)}l.href='data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 177.2 204">${logoMarkup(t.text,t.text,t.text)}</svg>`)}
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
  else if (button.dataset.photo) openPhoto(Number(button.dataset.photo));
  else if (button.hasAttribute('data-manage-filters')) manageFilters();
  else if (button.hasAttribute('data-project-new')) newProject();
  else if (button.dataset.projectEdit) editProject(Number(button.dataset.projectEdit));
  else if (button.dataset.projectDelete) deleteProject(Number(button.dataset.projectDelete));
  else if (button.dataset.t) setTheme(button.dataset.t);
  else if (button.hasAttribute('data-open-themes')) openThemes();
  else if (button.dataset.mode) setMode(button.dataset.mode);
  else if (button.dataset.size) { setPref('size', button.dataset.size); markSegment(button.closest('.seg'), 'size', button.dataset.size); }
  else if (button.dataset.category) updateFilters({category:button.dataset.category});
  else if (button.dataset.sort) updateFilters({sort:button.dataset.sort});
  else if (button.dataset.layout) setLayout(button.dataset.layout);
  else if (button.hasAttribute('data-reset-settings')) {
    prefs = {...DEFAULT_PREFS,graphiteDefault:true};
    saveLocal(SETTINGS_KEY,prefs);
    applyPrefs();
    settingsPage();
    showToast('Settings reset');
  }
});
app.addEventListener('input', event => { if (event.target.id === 'q') updateFilters(); });
app.addEventListener('change', event => {
  if (event.target.dataset.pref) setPref(event.target.dataset.pref,event.target.checked);
  if (event.target.dataset.prefSelect) setPref(event.target.dataset.prefSelect,event.target.value);
  if (event.target.hasAttribute('data-mode-system')) setMode(event.target.checked ? 'system' : effectiveMode());
});

document.addEventListener('keydown', event => {
  if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || !$('q')) return;
  if (event.target.closest('input,textarea,select,[contenteditable="true"]') || document.querySelector('dialog[open]')) return;
  event.preventDefault();
  $('q').focus();
});

function initArchive() {
  window.addEventListener('hashchange', route);
  applyPrefs();
  nav();
  sessionReady = loadSession().finally(() => { sessionKnown = true; syncGuestGate(); });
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
