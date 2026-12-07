// Redesign: side menu, search, gallery, settings with themes, members, requests, rules and credits.

// ---- side menu (opens from the right on phones) ----
function sideLink(href, icon, label, nav, extra = '') {
  return `<a class="sm-item" href="${href}" ${nav ? `data-nav="${nav}"` : ''} ${extra}>${ico(icon)}<span>${label}</span></a>`;
}
function sideButton(attr, icon, label) {
  return `<button type="button" class="sm-item" ${attr}>${ico(icon)}<span>${label}</span></button>`;
}
function renderSideMenu() {
  const p = accountProfile;
  $('sideAccount').innerHTML = p
    ? `<button type="button" class="sm-account" data-profile-id="${esc(p.id)}">${avatarMarkup(p)}<span><b>${esc(p.name)}</b>${roleBadge(p)}</span></button>`
    : `<button type="button" class="sm-account" data-login><span class="sm-guest">${ico('user')}</span><span><b>Guest</b><small>Log in with Discord</small></span></button>`;
  const manage = [
    isAdmin() ? sideButton('data-project-new', 'plus', 'Add project') : '',
    can('requests') ? sideLink('#/requests', 'request', 'Review requests') : '',
    can('reports') ? sideLink('#/moderation', 'moderation', 'Moderation') : '',
    can('users') ? sideLink('#/accounts', 'users', 'Accounts') : '',
    isOwner() ? sideLink('#/roles', 'key', 'Roles') : '',
    isOwner() ? sideButton('data-manage-filters', 'tag', 'Filters') : ''
  ].join('');
  $('sideNav').innerHTML = `<h4>Menu</h4>${sideLink('#/', 'home', 'Home', 'home')}${sideLink('#/chat', 'chat', 'Chat', 'chat')}${sideLink('#/settings', 'settings', 'Settings', 'settings')}
    <h4>Community</h4>${sideLink('#/rules', 'rules', 'Rules', 'rules')}${sideLink('#/users', 'users', 'Users', 'users')}${sideLink('#/requests', 'request', 'Requests', 'requests')}${sideLink('#/credits', 'star', 'Credits', 'credits')}
    ${manage ? `<h4>Manage</h4>${manage}` : ''}`;
  $('smDiscordIcon').innerHTML = ico('discord');
  setActiveTab(currentPage());
}
$('menuButton').addEventListener('click', () => { renderSideMenu(); $('sideMenu').showModal(); });
$('sideMenu').addEventListener('click', event => {
  if (event.target === $('sideMenu')) $('sideMenu').close();
  else if (event.target.closest('a[href^="#/"],[data-project-new],[data-manage-filters],[data-profile-id],[data-login]')) $('sideMenu').close();
});

// ---- home: Discord banner and announcement ----
function discordBanner() {
  const channels = ['announcements', 'general', 'drops', 'support'];
  const windows = channels.map((name, k) => `<div class="mw"><div class="mh"><i></i><i></i><i></i><b># ${name}</b></div>${[0, 1, 2].map(j =>
    `<div class="ml"><u></u><div><s class="${j === 0 ? 'h' : j === 2 && k % 2 ? 'g' : ''}" style="width:${j ? 50 + ((k * 3 + j * 7) % 5) * 10 : 40}%"></s><s style="width:${30 + ((k + j) * 13) % 50}%"></s></div></div>`).join('')}</div>`).join('');
  return `<section class="dcb" aria-label="Discord community">
    <div class="dci"><div class="dtx"><div class="dbr"><span class="dico">${ico('discord')}</span><b>Kubo</b><span>community</span></div>
      <h2>Join the Kubo<br><em>Discord server</em></h2><p>Drops, updates &amp; support</p></div>
      <div class="dmk" aria-hidden="true"><div class="dpl">${windows}</div></div></div>
    <div class="dmid"><small>Community · Discord</small><h3>Join the Kubo Discord server</h3><p>Drops, updates and support from the community.</p></div>
    <a class="dcta" href="${discordInvite}" target="_blank" rel="noopener noreferrer">${ico('discord')}<span>Join Kubo Discord</span>${ico('link')}</a>
  </section>`;
}
function renderAnnouncement() {
  const node = $('announcement');
  if (!node) return;
  const newest = [...entries].sort((a, b) => b.date - a.date)[0];
  node.hidden = !newest;
  if (newest) node.innerHTML = `<span class="aic">${ico('megaphone')}</span><p><a href="#/entry/${newest.id}"><b>${esc(newest.title)}</b></a> is the newest project — ${esc(newest.desc)}</p>`;
}

// ---- dropdowns and whole-card links ----
document.addEventListener('click', event => {
  const sortButton = event.target.closest('#sortButton');
  const drop = $('sortButton')?.closest('.sdrop');
  if (sortButton) { const open = !drop.classList.contains('open'); drop.classList.toggle('open', open); sortButton.setAttribute('aria-expanded', String(open)); return; }
  if (drop && (event.target.closest('[data-sort]') || !event.target.closest('.sdrop'))) { drop.classList.remove('open'); $('sortButton').setAttribute('aria-expanded', 'false'); }
  const hdd = document.querySelector('.hdd');
  const hddButton = event.target.closest('.hdd-button');
  if (hddButton) { const open = !hdd.classList.contains('open'); hdd.classList.toggle('open', open); hddButton.setAttribute('aria-expanded', String(open)); }
  else if (!event.target.closest('.hdd-menu') || event.target.closest('a')) { hdd.classList.remove('open'); hdd.querySelector('.hdd-button').setAttribute('aria-expanded', 'false'); }
  const card = event.target.closest('.card[data-href]');
  if (card && !event.target.closest('a,button,input,select,textarea')) location.hash = card.dataset.href.slice(1);
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  document.querySelector('.sdrop.open')?.classList.remove('open');
  document.querySelector('.hdd.open')?.classList.remove('open');
});

// ---- project gallery: swipe on touch, drag with a mouse, tap to open full screen ----
let galleryDragged = false;
function dragScroll(track, onSettle) {
  let down = false, startX = 0, startLeft = 0;
  track.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    down = true; galleryDragged = false; startX = event.clientX; startLeft = track.scrollLeft;
  });
  track.addEventListener('pointermove', event => {
    if (!down) return;
    const dx = event.clientX - startX;
    if (Math.abs(dx) > 5) { galleryDragged = true; track.classList.add('drag'); }
    if (galleryDragged) track.scrollLeft = startLeft - dx;
  });
  const up = event => {
    if (!down) return;
    down = false; track.classList.remove('drag');
    if (!galleryDragged) return;
    const width = track.clientWidth, dx = event.clientX - startX;
    let index = Math.round(startLeft / width);
    if (dx < -50) index++; else if (dx > 50) index--;
    index = Math.max(0, Math.min(track.children.length - 1, index));
    track.scrollTo({ left: index * width, behavior: 'smooth' });
    onSettle?.(index);
  };
  track.addEventListener('pointerup', up);
  track.addEventListener('pointerleave', up);
  track.addEventListener('click', event => { if (galleryDragged) { event.stopPropagation(); event.preventDefault(); galleryDragged = false; } }, true);
}
function mountGallery() {
  const track = $('car');
  if (!track) return;
  const dots = $('carDots');
  track.addEventListener('scroll', () => {
    const index = Math.round(track.scrollLeft / track.clientWidth);
    dots?.querySelectorAll('i').forEach((dot, i) => dot.classList.toggle('on', i === index));
  }, { passive: true });
  dragScroll(track);
}
function openLightbox(photos, index) {
  const track = $('lbTrack');
  track.innerHTML = photos.map(src => `<div class="lb-slide"><img src="${esc(src)}" alt="" referrerpolicy="no-referrer" draggable="false"></div>`).join('');
  const count = () => { const i = Math.round(track.scrollLeft / track.clientWidth); $('lbCount').textContent = photos.length > 1 ? `${i + 1} / ${photos.length}` : ''; return i; };
  track.onscroll = count;
  $('lightbox').showModal();
  track.scrollLeft = index * track.clientWidth;
  count();
}
dragScroll($('lbTrack'));
$('lightbox').addEventListener('click', event => { if (event.target.classList.contains('lb-slide') || event.target === $('lightbox')) $('lightbox').close(); });
$('lightbox').addEventListener('keydown', event => {
  const track = $('lbTrack');
  if (event.key === 'ArrowRight') track.scrollBy({ left: track.clientWidth, behavior: 'smooth' });
  if (event.key === 'ArrowLeft') track.scrollBy({ left: -track.clientWidth, behavior: 'smooth' });
});
$('lightbox').addEventListener('close', () => {
  const track = $('car');
  if (track) track.scrollLeft = Math.round($('lbTrack').scrollLeft / $('lbTrack').clientWidth) * track.clientWidth;
});

// ---- search palette ----
let searchTag = 'all', searchIndex = 0, searchList = [];
async function openSearch() {
  const dialog = $('searchDialog');
  $('searchInput').value = '';
  searchTag = 'all'; searchIndex = 0;
  dialog.showModal();
  $('searchInput').focus();
  renderSearch();
  if (!catalogLoaded) { try { await loadCatalog(); } catch {} if (dialog.open) renderSearch(); }
}
function renderSearch() {
  const query = $('searchInput').value.trim().toLowerCase();
  $('searchTags').innerHTML = [['all', 'All'], ...Object.keys(cats).map(k => [k, cats[k][0]])]
    .map(([slug, name]) => `<button type="button" role="radio" aria-checked="${searchTag === slug}" data-search-tag="${esc(slug)}">${esc(name)}</button>`).join('');
  searchList = entries.filter(e => (searchTag === 'all' || e.c === searchTag) &&
    [e.title, e.desc, e.author?.name || '', cat(e.c)[0]].join(' ').toLowerCase().includes(query));
  if (!query) searchList.sort((a, b) => entryScore(b) - entryScore(a));
  searchList = searchList.slice(0, 30);
  searchIndex = Math.min(searchIndex, Math.max(searchList.length - 1, 0));
  const mark = text => {
    if (!query) return esc(text);
    const i = text.toLowerCase().indexOf(query);
    return i < 0 ? esc(text) : esc(text.slice(0, i)) + '<mark>' + esc(text.slice(i, i + query.length)) + '</mark>' + esc(text.slice(i + query.length));
  };
  $('searchResults').innerHTML = !catalogLoaded ? '<p class="sd-empty">Loading projects…</p>' : searchList.length
    ? `<p class="sd-label">${query ? `${searchList.length} result${searchList.length === 1 ? '' : 's'}` : 'Top rated'}</p>` + searchList.map((e, i) =>
      `<a class="sd-row${i === searchIndex ? ' on' : ''}" role="option" aria-selected="${i === searchIndex}" href="#/entry/${e.id}" data-search-row="${i}" style="--accent:${cat(e.c)[1]}">
        <span class="sd-thumb">${safeImage(e.images[0]) ? `<img src="${esc(safeImage(e.images[0]))}" alt="" referrerpolicy="no-referrer">` : logoSvg()}</span>
        <span class="sd-text"><b>${mark(e.title)}</b><small>${esc(cat(e.c)[0])} · ${esc(e.author?.name || 'Former member')}</small></span>
        <span class="sd-go" aria-hidden="true">↵</span></a>`).join('')
    : `<p class="sd-empty">Nothing found for “${esc(query)}”.</p>`;
}
$('searchInput').addEventListener('input', () => { searchIndex = 0; renderSearch(); });
$('searchDialog').addEventListener('click', event => {
  if (event.target === $('searchDialog')) $('searchDialog').close();
  const tag = event.target.closest('[data-search-tag]');
  if (tag) { searchTag = tag.dataset.searchTag; searchIndex = 0; renderSearch(); $('searchInput').focus(); }
  if (event.target.closest('[data-search-row]')) $('searchDialog').close();
});
$('searchDialog').addEventListener('keydown', event => {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    if (!searchList.length) return;
    searchIndex = (searchIndex + (event.key === 'ArrowDown' ? 1 : -1) + searchList.length) % searchList.length;
    renderSearch();
    $('searchResults').querySelector('.sd-row.on')?.scrollIntoView({ block: 'nearest' });
  } else if (event.key === 'Enter' && event.target === $('searchInput') && searchList[searchIndex]) {
    event.preventDefault();
    $('searchDialog').close();
    location.hash = '#/entry/' + searchList[searchIndex].id;
  }
});
document.addEventListener('click', event => { if (event.target.closest('[data-open-search]')) openSearch(); });

// ---- settings: profile, themes, tools, account ----
let themeQuery = '';
function themeSwatch(t, small) {
  return `<span class="tsw${small ? ' s' : ''}" style="background:${t.bg}"><i style="background:${t.surface2}"></i><em style="background:${t.brand2}"></em></span>`;
}
function themeList() {
  const q = themeQuery.toLowerCase();
  const groups = Object.keys(THEME_GROUPS).map(group => {
    const list = THEMES.filter(t => t.group === group && (t.name.toLowerCase().includes(q) || group.toLowerCase().includes(q)));
    return list.length ? `<div class="thgl">${group}</div><div class="thgg">${list.map(t => `<button type="button" class="thr" role="radio" aria-checked="${t.id === currentTheme().id}" aria-label="${esc(t.name)} theme" data-theme="${t.id}">${themeSwatch(t, true)}<span>${esc(t.name)}</span>${ico('check')}</button>`).join('')}</div>` : '';
  }).join('');
  return groups || `<p class="sd-empty">No themes match “${esc(themeQuery)}”.</p>`;
}
function themePicker() {
  const t = currentTheme();
  return `<div class="thdd" id="themePicker"><button type="button" class="thsel" data-theme-toggle aria-expanded="false">${themeSwatch(t)}<span class="thsn"><b>${esc(t.name)}</b><small>${t.group}${t.id === 'black' ? ' · default' : ''}</small></span>${ico('chevronDown')}</button>
    <div class="thpanel"><div class="thin"><label class="thsearch">${ico('search')}<input id="themeSearch" type="search" aria-label="Search themes" placeholder="Search ${THEMES.length} themes" autocomplete="off"></label>
      <div class="thlist" id="themeList" role="radiogroup" aria-label="Theme">${themeList()}</div></div></div></div>`;
}
function refreshThemePicker() {
  const picker = $('themePicker');
  if (!picker) return;
  const t = currentTheme();
  picker.querySelector('.thsel .tsw').outerHTML = themeSwatch(t);
  picker.querySelector('.thsn b').textContent = t.name;
  picker.querySelector('.thsn small').textContent = t.group + (t.id === 'black' ? ' · default' : '');
  picker.querySelectorAll('.thr').forEach(button => button.setAttribute('aria-checked', String(button.dataset.theme === t.id)));
}
function renderSettings() {
  const p = accountProfile;
  const profile = p
    ? `<div class="prof">${avatarMarkup(p)}<div><b>${esc(p.name)}</b><small>@${esc(p.username)} · ${roleBadge(p)}</small></div></div>
      <form class="pform" id="profileForm">
        <label class="fl"><span>Display name <i>empty uses your Discord name</i></span><input name="displayName" maxlength="32" value="${esc(p.displayName || '')}" placeholder="${esc(p.username)}"></label>
        <label class="fl"><span>About <i>optional</i></span><textarea name="bio" maxlength="160" rows="3" placeholder="A few words about you">${esc(p.bio || '')}</textarea></label>
        <div class="pff"><small id="bioCount">${(p.bio || '').length}/160</small><button type="submit" class="white">Save profile</button></div></form>`
    : `<div class="srow"><div><b>You're browsing as a guest</b><small>Log in to set up your profile.</small></div><button type="button" class="white" data-login>Log in with Discord</button></div>`;
  app.innerHTML = `<div class="detail settings-page"><h1>Settings</h1>
    <section class="box"><h2 class="box-title">Profile</h2>${profile}</section>
    <section class="box"><h2 class="box-title">Theme</h2>${themePicker()}</section>
    <section class="box"><h2 class="box-title">Community</h2><a class="srow srow-link" href="${discordInvite}" target="_blank" rel="noopener noreferrer"><div><b>Discord server</b><small>Updates, drops and support</small></div>${ico('link')}</a></section>
    ${p ? `<section class="box"><h2 class="box-title">Account</h2><div class="srow"><div><b>Log out</b><small>You can log back in with Discord anytime.</small></div><button type="button" data-settings-logout>Log out</button></div></section>` : ''}</div>`;
}
document.addEventListener('click', event => {
  const toggle = event.target.closest('[data-theme-toggle]');
  const picker = $('themePicker');
  if (toggle) {
    const open = !picker.classList.contains('open');
    picker.classList.toggle('open', open);
    toggle.setAttribute('aria-expanded', String(open));
    if (open) setTimeout(() => $('themeSearch')?.focus({ preventScroll: true }), 200);
  } else if (picker?.classList.contains('open') && !event.target.closest('#themePicker')) picker.classList.remove('open');
  if (event.target.closest('[data-settings-logout]')) logout();
});
app.addEventListener('input', event => {
  if (event.target.id === 'themeSearch') { themeQuery = event.target.value; $('themeList').innerHTML = themeList(); }
  if (event.target.name === 'bio' && $('bioCount')) $('bioCount').textContent = event.target.value.length + '/160';
});
app.addEventListener('submit', async event => {
  if (event.target.id !== 'profileForm') return;
  event.preventDefault();
  const form = new FormData(event.target), button = event.target.querySelector('[type=submit]');
  button.disabled = true;
  try {
    await apiWrite('profile_update', { displayName: (form.get('displayName') || '').trim(), bio: (form.get('bio') || '').trim() });
    await loadSession();
    showToast('Profile saved');
  } catch (error) { reportActionError(error); }
  finally { button.disabled = false; }
});

// ---- users: everyone sees members, the owner can edit each person's role ----
let membersQuery = '', membersTimer = 0, memberList = [];
function memberCard(person) {
  const editable = isOwner() && person.role !== 'owner' && person.id !== accountProfile?.id;
  return `<article class="ucard" style="--role:${roleColor(person)}">${personButton(person, false)}
    <div class="nm"><b>${esc(person.name)}</b><div>${roleBadge(person)}</div><small>Joined ${esc(new Date(person.createdAt).toLocaleDateString())}</small></div>
    ${editable ? `<button type="button" class="upen" data-edit-member="${esc(person.id)}" aria-label="Edit ${esc(person.name)}">${ico('pencil')}</button>` : ''}</article>`;
}
async function loadMembers(signal, cursor) {
  const node = $('membersList');
  const data = await apiGet('members', { q: membersQuery || null, before: cursor?.createdAt, beforeId: cursor?.id }, { signal });
  if (signal.aborted || !node?.isConnected) return;
  $('membersTotal').textContent = `${fmt(data.total)} registered ${data.total === 1 ? 'member' : 'members'}.`;
  const rows = data.members.slice(0, 40);
  memberList = cursor ? memberList.concat(rows) : rows;
  node.querySelector('[data-load-more]')?.remove();
  if (!cursor) node.innerHTML = rows.length ? '' : `<p class="community-empty">${membersQuery ? 'No members match this search.' : 'No one has registered yet.'}</p>`;
  node.insertAdjacentHTML('beforeend', rows.map(memberCard).join(''));
  if (data.members.length > 40) {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'compact-button list-more'; button.dataset.loadMore = ''; button.textContent = 'Load more';
    button.addEventListener('click', () => { button.disabled = true; loadMembers(signal, rows.at(-1)).catch(error => showToast(error.message, true)); });
    node.append(button);
  }
}
async function showMembers() {
  const signal = activePage.signal;
  pageShell('Users', '', `<p class="page-sub" id="membersTotal"></p>
    <label class="searchfield users-filter">${ico('search')}<input id="membersSearch" type="search" aria-label="Search users" placeholder="Search users" maxlength="80" value="${esc(membersQuery)}"></label>
    <div id="membersList" class="ugrid">${skeleton(4)}</div>`);
  await sessionReady;
  if (signal.aborted) return;
  loadMembers(signal).catch(error => pageError($('membersList'), error, route));
}
app.addEventListener('input', event => {
  if (event.target.id !== 'membersSearch') return;
  membersQuery = event.target.value.trim();
  clearTimeout(membersTimer);
  membersTimer = setTimeout(() => loadMembers(activePage.signal).catch(error => pageError($('membersList'), error, route)), 250);
});
async function editMember(id) {
  const person = memberList.find(m => m.id === id);
  if (!person || !isOwner()) return;
  let roles;
  try { roles = await apiGet('roles'); } catch (error) { reportActionError(error); return; }
  const current = roles.find(r => r.key === person.role);
  const perms = current?.key === 'member' ? [] : current?.permissions || [];
  const shared = current && !current.builtin && current.members > 1 ? current.members : 0;
  const fields = `<div class="ued-head">${avatarMarkup(person)}<div><b>${esc(person.name)}</b><small>@${esc(person.username)}</small></div></div>
    <label>Role name<input name="name" maxlength="30" required value="${esc(person.roleName || 'Member')}" placeholder="e.g. Moderator" list="roleNames"></label>
    <datalist id="roleNames">${roles.filter(r => r.key !== 'owner').map(r => `<option value="${esc(r.name)}">`).join('')}</datalist>
    <div class="field-label">Permissions</div><div class="perm-grid">${PERMISSIONS.map(([value, title]) =>
      `<label class="pchk"><input type="checkbox" name="permissions" value="${value}" ${perms.includes(value) ? 'checked' : ''}><i>${ico('check')}</i><span>${title}</span></label>`).join('')}</div>
    <p class="action-note">${shared ? `${shared} people share the role “${esc(current.name)}”. Saving changes its permissions for all of them. Type a new name to give ${esc(person.name)} a separate role.` : 'Typing an existing role name gives that role. A new name creates a role. “Member” removes staff permissions.'}</p>`;
  openAction('Edit user', fields, 'Save', async form => {
    const name = (form.get('name') || '').trim(), permissions = form.getAll('permissions');
    if (!name) throw new ApiError(400, 'Type a role name.');
    if (name.toLowerCase() === 'owner') throw new ApiError(400, '“Owner” is reserved.');
    let key;
    if (name.toLowerCase() === 'member') key = 'member';
    else {
      const match = roles.find(r => !r.builtin && r.name.toLowerCase() === name.toLowerCase());
      if (match) {
        const changed = match.name !== name || [...match.permissions].sort().join() !== [...permissions].sort().join();
        if (changed) await apiWrite('role_update', { key: match.key, name, color: match.color, permissions });
        key = match.key;
      } else key = (await apiWrite('role_create', { name, color: ROLE_COLORS[5], permissions })).key;
    }
    if (key !== person.role) await apiWrite('set_role', { profileId: person.id, role: key, reason: 'Changed on the Users page' });
    return name;
  }, name => { showToast(`${person.name} is now ${name}`); if (currentPage() === 'users') loadMembers(activePage.signal).catch(() => {}); });
}
document.addEventListener('click', event => {
  const edit = event.target.closest('[data-edit-member]');
  if (edit) editMember(edit.dataset.editMember);
});

// ---- requests: members send one, staff with "Review requests" see the inbox ----
const REQUEST_TABS = [['new', 'New'], ['accepted', 'Accepted'], ['done', 'Done'], ['declined', 'Declined']];
let requestTab = 'new', requestDecline = null, requestSent = false, requestCategory = '';
async function showRequests() {
  const signal = activePage.signal;
  app.innerHTML = `<div class="detail community-page">${skeleton(2)}</div>`;
  await sessionReady;
  if (signal.aborted) return;
  if (can('requests')) return requestInbox(signal);
  if (!catalogLoaded) { try { await loadCatalog(); } catch {} if (signal.aborted) return; }
  requestForm();
}
function requestForm() {
  if (requestSent) {
    app.innerHTML = `<div class="detail rq-wrap"><div class="box rq-ok"><span class="rq-ok-icon">${ico('check')}</span><h2>Request sent</h2><p>Staff will review it. You'll get a notification when it's answered.</p><button type="button" data-request-again>Send another request</button></div></div>`;
    return;
  }
  const names = categoryList.map(c => c.name);
  if (!names.includes(requestCategory)) requestCategory = names[0] || '';
  app.innerHTML = `<div class="detail rq-wrap"><h1>Request a project</h1><p class="page-sub">Tell us what you want to see in the archive. Staff will review every request.</p>
    <form class="box rq-form" id="requestForm" novalidate>
      <label class="fl"><span>Title</span><span class="rq-count-wrap"><input name="title" maxlength="80" minlength="4" required placeholder="e.g. Kubo Client for 1.20.4"><small class="rq-count" id="requestCount">0/80</small></span></label>
      ${names.length ? `<div class="fl"><span>Category</span><div class="rq-cats" role="radiogroup" aria-label="Category">${categoryList.map(c => `<button type="button" role="radio" aria-checked="${c.name === requestCategory}" data-request-category="${esc(c.name)}"><i class="cdot" style="--c:${esc(c.color)}"></i>${esc(c.name)}</button>`).join('')}</div></div>` : ''}
      <label class="fl"><span>Description</span><textarea name="description" maxlength="400" rows="4" placeholder="Version, features, why you need it"></textarea></label>
      <label class="fl"><span>Link <i>optional</i></span><input name="link" type="url" maxlength="500" placeholder="https://"></label>
      <p id="requestError" class="form-error" role="alert" hidden></p>
      <button type="submit" class="pdl">${accountProfile ? 'Send request' : 'Log in with Discord to send'}</button>
      <p class="rq-note">Original content only — requests for cracked software are declined.</p>
    </form></div>`;
}
function requestCard(r) {
  const actions = r.status === 'new'
    ? `<button type="button" class="white" data-request-set="${r.id}" data-status="accepted">Accept</button><button type="button" data-request-decline="${r.id}">Decline</button>`
    : r.status === 'accepted'
      ? `<button type="button" class="white" data-request-set="${r.id}" data-status="done">Mark done</button><button type="button" data-request-set="${r.id}" data-status="new">Undo</button>`
      : `<button type="button" data-request-set="${r.id}" data-status="new">Reopen</button>`;
  const color = categoryList.find(c => c.name === r.category)?.color || '#8a8f9e';
  return `<article class="rqc"><div class="tx"><div class="rqt"><b>${esc(r.title)}</b>${r.category ? `<span class="rqcat"><i class="cdot" style="--c:${esc(color)}"></i>${esc(r.category)}</span>` : ''}</div>
      ${r.description ? `<p>${esc(r.description)}</p>` : ''}
      ${r.link ? `<a class="rqlink" href="${esc(r.link)}" target="_blank" rel="noopener noreferrer nofollow">${esc(r.link)}</a>` : ''}
      ${r.reason ? `<div class="rqwhy">Reason: ${esc(r.reason)}</div>` : ''}
      <div class="rqm">${personButton(r.author)}<span>· ${esc(ago(r.date))}</span></div>
      ${requestDecline === r.id ? `<div class="rqwin"><input id="declineReason" maxlength="140" placeholder="Reason (shown to the user)" aria-label="Reason"><button type="button" data-request-cancel>Cancel</button><button type="button" class="danger-fill" data-request-set="${r.id}" data-status="declined">Decline</button></div>` : ''}
    </div><div class="rqacts">${actions}</div></article>`;
}
async function requestInbox(signal, cursor) {
  if (!cursor) app.innerHTML = `<div class="detail community-page"><h1>Submitted requests</h1><p class="page-sub">Review what the community asked for.</p>
    <div class="rq-tabs" id="requestTabs" role="tablist"></div><div class="rqlist" id="requestList">${skeleton(3)}</div></div>`;
  try {
    const data = await apiGet('requests', { status: requestTab, before: cursor || null }, { signal });
    if (signal.aborted || !$('requestList')) return;
    $('requestTabs').innerHTML = REQUEST_TABS.map(([key, label]) => `<button type="button" role="tab" aria-selected="${key === requestTab}" data-request-tab="${key}">${label}<b>${fmt(data.counts[key] || 0)}</b></button>`).join('');
    const list = $('requestList');
    list.querySelector('[data-load-more]')?.remove();
    const rows = data.items.slice(0, 30);
    if (!cursor) list.innerHTML = rows.length ? '' : `<p class="community-empty">No ${requestTab} requests.</p>`;
    list.insertAdjacentHTML('beforeend', rows.map(requestCard).join(''));
    if (data.items.length > 30) list.insertAdjacentHTML('beforeend', `<button type="button" class="compact-button list-more" data-load-more data-request-more="${rows.at(-1).id}">Load more</button>`);
  } catch (error) { pageError($('requestList'), error, route); }
}
app.addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.dataset.requestCategory) {
    requestCategory = button.dataset.requestCategory;
    button.parentElement.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b === button)));
  } else if (button.hasAttribute('data-request-again')) { requestSent = false; requestForm(); }
  else if (button.dataset.requestTab) { requestTab = button.dataset.requestTab; requestDecline = null; requestInbox(activePage.signal); }
  else if (button.dataset.requestMore) requestInbox(activePage.signal, Number(button.dataset.requestMore));
  else if (button.dataset.requestDecline) { requestDecline = Number(button.dataset.requestDecline); requestInbox(activePage.signal).then(() => $('declineReason')?.focus()); }
  else if (button.hasAttribute('data-request-cancel')) { requestDecline = null; requestInbox(activePage.signal); }
  else if (button.dataset.requestSet) {
    button.disabled = true;
    try {
      const status = button.dataset.status;
      await apiWrite('request_review', { id: Number(button.dataset.requestSet), status, reason: status === 'declined' ? ($('declineReason')?.value || '').trim() || 'Not a fit for the archive.' : '' });
      requestDecline = null;
      showToast(({ accepted: 'Request accepted', done: 'Marked as done', declined: 'Request declined', new: 'Moved back to New' })[status]);
      requestInbox(activePage.signal);
    } catch (error) { button.disabled = false; reportActionError(error); }
  }
});
app.addEventListener('input', event => {
  if (event.target.form?.id === 'requestForm' && event.target.name === 'title') { $('requestCount').textContent = event.target.value.length + '/80'; event.target.classList.remove('invalid'); }
});
app.addEventListener('keydown', event => { if (event.target.id === 'declineReason' && event.key === 'Enter') { event.preventDefault(); app.querySelector('[data-status="declined"]')?.click(); } });
app.addEventListener('submit', async event => {
  if (event.target.id !== 'requestForm') return;
  event.preventDefault();
  if (!accountProfile) return requireLogin('send requests');
  const form = new FormData(event.target), error = $('requestError'), title = (form.get('title') || '').trim(), link = (form.get('link') || '').trim();
  const fail = message => { error.textContent = message; error.hidden = false; };
  error.hidden = true;
  if (title.length < 4) { event.target.elements.title.classList.add('invalid'); event.target.elements.title.focus(); return fail('The title needs at least 4 characters.'); }
  if (link && !/^https:\/\//i.test(link)) return fail('The link must start with https://');
  const button = event.target.querySelector('[type=submit]');
  button.disabled = true;
  try {
    await apiWrite('request_create', { title, category: requestCategory, description: (form.get('description') || '').trim(), link });
    requestSent = true;
    requestForm();
  } catch (err) { button.disabled = false; if (err.status === 401) reportActionError(err); else fail(err.message); }
});

// ---- rules and credits: pages the owner edits ----
const DEFAULT_RULES = {
  intro: 'Keep Kubo a good place for everyone.',
  rules: [
    { title: 'Be respectful', text: 'No harassment, hate speech or personal attacks.' },
    { title: 'Original content only', text: 'Share your own work or work you have permission to share. No cracked or stolen software.' },
    { title: 'No malware', text: 'Files are checked. Uploading anything harmful gets you banned.' },
    { title: 'Keep chat on topic', text: 'No spam or advertising.' },
    { title: 'Credit authors', text: 'If you build on someone else’s work, credit them.' },
    { title: 'Staff decisions are final', text: 'If you disagree, open a ticket in the Discord server.' }
  ]
};
const pageContent = {};
async function loadContent(key, signal) {
  const result = await apiGet('content', { key }, { signal });
  pageContent[key] = result.data;
  return result.data;
}
function editButton(attr) {
  return isOwner() ? `<button type="button" class="sbtn" ${attr}>${ico('pencil')}<span>Edit</span></button>` : '';
}
async function showRules() {
  const signal = activePage.signal;
  pageShell('Rules', '', `<div id="rulesBody">${skeleton(3)}</div>`);
  await sessionReady;
  let data;
  try { data = await loadContent('rules', signal); } catch (error) { return pageError($('rulesBody'), error, route); }
  if (signal.aborted || !$('rulesBody')) return;
  data = data || DEFAULT_RULES;
  $('rulesBody').innerHTML = `<div class="page-head-row"><p class="page-sub">${esc(data.intro || '')}</p>${editButton('data-edit-rules')}</div>
    <div class="box rules">${data.rules.length ? data.rules.map((rule, i) => `<div class="rule"><span>${String(i + 1).padStart(2, '0')}</span><div><b>${esc(rule.title)}</b>${rule.text ? `<p>${esc(rule.text)}</p>` : ''}</div></div>`).join('') : '<p class="community-empty">No rules yet.</p>'}</div>`;
}
function creditPhoto(person) {
  const src = safeImage(person.photo || '');
  return `<span class="cc-photo">${src ? `<img src="${esc(src)}" alt="" referrerpolicy="no-referrer" loading="lazy">` : (person.name ? esc(initials(person.name)) : ico('user'))}</span>`;
}
async function showCredits() {
  const signal = activePage.signal;
  pageShell('Credits', '', `<div id="creditsBody">${skeleton(3)}</div>`);
  await sessionReady;
  let data;
  try { data = await loadContent('credits', signal); } catch (error) { return pageError($('creditsBody'), error, route); }
  if (signal.aborted || !$('creditsBody')) return;
  const people = data?.people || [];
  $('creditsBody').innerHTML = `<div class="page-head-row"><p class="page-sub">The people behind Kubo Archive.</p>${editButton('data-edit-credits')}</div>
    <div class="cg">${people.map(person => `<article class="cc">${creditPhoto(person)}<b>${esc(person.name)}</b>${person.role ? `<span class="badge cc-role">${esc(person.role)}</span>` : ''}
      ${person.about ? `<p>${esc(person.about)}</p>` : ''}
      ${person.links.length ? `<div class="cc-links">${person.links.map(link => `<a href="${esc(link.url)}" target="_blank" rel="noopener noreferrer nofollow">${ico('link')}${esc(link.label)}</a>`).join('')}</div>` : ''}</article>`).join('')
      || `<p class="community-empty">${isOwner() ? 'No one here yet. Press Edit to add people.' : 'The team will appear here soon.'}</p>`}</div>
    ${data?.thanks ? `<section class="box thanks"><h2 class="box-title">Special thanks</h2><p>${esc(data.thanks)}</p></section>` : ''}`;
}

// Editors: rows can be added, removed and moved; the form is read from the rows on save.
function rowTools() {
  return `<div class="ed-tools"><button type="button" class="icon-button" data-row-up aria-label="Move up">${ico('arrowUp')}</button><button type="button" class="icon-button" data-row-down aria-label="Move down">${ico('arrowDown')}</button><button type="button" class="icon-button danger" data-row-remove aria-label="Remove">${ico('trash')}</button></div>`;
}
function ruleRow(rule = { title: '', text: '' }) {
  return `<div class="ed-row" data-ed-row><div class="ed-fields"><input data-f="title" maxlength="80" placeholder="Rule title" aria-label="Rule title" value="${esc(rule.title)}">
    <textarea data-f="text" maxlength="400" rows="2" placeholder="Details (optional)" aria-label="Rule details">${esc(rule.text)}</textarea></div>${rowTools()}</div>`;
}
function linkRow(link = { label: '', url: '' }) {
  return `<div class="ed-link" data-ed-link><input data-l="label" maxlength="30" placeholder="Name, e.g. GitHub" aria-label="Link name" value="${esc(link.label)}"><input data-l="url" type="url" maxlength="500" placeholder="https://" aria-label="Link" value="${esc(link.url)}"><button type="button" class="icon-button danger" data-link-remove aria-label="Remove link">${ico('close')}</button></div>`;
}
function personRow(person = { name: '', role: '', about: '', photo: '', links: [] }) {
  return `<div class="ed-row ed-person" data-ed-row>
    <label class="ed-photo" title="Upload a photo">${creditPhoto(person)}<input type="file" accept="image/*" data-photo-upload hidden><span class="ed-photo-edit">${ico('image')}</span></label>
    <div class="ed-fields">
      <div class="ed-pair"><input data-f="name" maxlength="40" placeholder="Name" aria-label="Name" value="${esc(person.name)}"><input data-f="role" maxlength="40" placeholder="Role, e.g. Developer" aria-label="Role" value="${esc(person.role)}"></div>
      <input data-f="photo" type="url" maxlength="500" placeholder="Photo link (https://) or upload" aria-label="Photo link" value="${esc(person.photo)}">
      <textarea data-f="about" maxlength="160" rows="2" placeholder="What they did (optional)" aria-label="Description">${esc(person.about)}</textarea>
      <div class="ed-links" data-ed-links>${person.links.map(linkRow).join('')}</div>
      <button type="button" class="pill-button ed-add-link" data-add-link-row>${ico('link')}<span>Add link</span></button>
    </div>${rowTools()}</div>`;
}
function readRows(selector) { return [...$('actionFields').querySelectorAll(selector)]; }
const field = (row, name) => (row.querySelector(`:scope > .ed-fields [data-f="${name}"], :scope > .ed-fields > .ed-pair [data-f="${name}"]`)?.value || '').trim();
function editRules() {
  const data = pageContent.rules || DEFAULT_RULES;
  openAction('Edit rules', `<label>Intro<textarea name="intro" maxlength="300" rows="2">${esc(data.intro || '')}</textarea></label>
    <div class="ed-list" id="edList">${data.rules.map(ruleRow).join('')}</div>
    <button type="button" class="pill-button" data-add-row="rule">${ico('plus')}<span>Add rule</span></button>`, 'Save rules', async form => {
    const rules = readRows('#edList [data-ed-row]').map(row => ({ title: field(row, 'title'), text: field(row, 'text') })).filter(rule => rule.title || rule.text);
    if (rules.some(rule => !rule.title)) throw new ApiError(400, 'Every rule needs a title.');
    return apiWrite('content_update', { key: 'rules', data: { intro: (form.get('intro') || '').trim(), rules } });
  }, () => { showToast('Rules saved'); if (currentPage() === 'rules') showRules(); }, { wide: true });
}
function editCredits() {
  const data = pageContent.credits || { thanks: '', people: [] };
  openAction('Edit credits', `<div class="ed-list" id="edList">${data.people.map(personRow).join('')}</div>
    <button type="button" class="pill-button" data-add-row="person">${ico('plus')}<span>Add person</span></button>
    <label>Special thanks<textarea name="thanks" maxlength="400" rows="2" placeholder="Optional">${esc(data.thanks || '')}</textarea></label>`, 'Save credits', async form => {
    if ($('actionFields').querySelector('[data-uploading]')) throw new ApiError(400, 'Wait for the photo upload to finish.');
    const people = readRows('#edList [data-ed-row]').map(row => ({
      name: field(row, 'name'), role: field(row, 'role'), about: field(row, 'about'), photo: field(row, 'photo'),
      links: [...row.querySelectorAll('[data-ed-link]')].map(link => ({ label: link.querySelector('[data-l="label"]').value.trim(), url: link.querySelector('[data-l="url"]').value.trim() })).filter(link => link.url)
    })).filter(person => person.name || person.role || person.about || person.photo);
    if (people.some(person => !person.name)) throw new ApiError(400, 'Every person needs a name.');
    if (people.some(person => person.photo && !/^https:\/\//i.test(person.photo))) throw new ApiError(400, 'Photo links must start with https://');
    if (people.some(person => person.links.some(link => !/^https:\/\//i.test(link.url)))) throw new ApiError(400, 'Links must start with https://');
    return apiWrite('content_update', { key: 'credits', data: { thanks: (form.get('thanks') || '').trim(), people } });
  }, () => { showToast('Credits saved'); if (currentPage() === 'credits') showCredits(); }, { wide: true });
}
async function uploadCreditPhoto(input) {
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  const row = input.closest('[data-ed-row]'), label = input.closest('.ed-photo');
  label.dataset.uploading = '';
  try {
    const photo = await preparePhoto(file);
    if (!PHOTO_TYPES.includes(photo.type)) throw new ApiError(415, 'Use a PNG, JPEG, WebP or GIF photo.');
    if (photo.size > 4 * 1024 * 1024) throw new ApiError(413, 'The photo must be 4 MB or smaller.');
    const response = await apiFetch(apiUrl('image_upload'), { method: 'POST', headers: { 'Content-Type': photo.type, 'X-Kubo-CSRF': csrfToken }, body: photo }, 60000);
    const { url } = await responseData(response);
    row.querySelector('[data-f="photo"]').value = url;
    label.querySelector('.cc-photo').outerHTML = creditPhoto({ photo: url, name: field(row, 'name') });
  } catch (error) { showToast(error.message, true); }
  finally { delete label.dataset.uploading; }
}
document.addEventListener('click', event => {
  if (event.target.closest('[data-edit-rules]')) editRules();
  if (event.target.closest('[data-edit-credits]')) editCredits();
});
$('actionFields').addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const row = button.closest('[data-ed-row]');
  if (button.dataset.addRow) {
    $('edList').insertAdjacentHTML('beforeend', button.dataset.addRow === 'rule' ? ruleRow() : personRow());
    $('edList').lastElementChild.querySelector('input').focus();
  } else if (button.hasAttribute('data-row-remove')) row.remove();
  else if (button.hasAttribute('data-row-up') && row.previousElementSibling) row.previousElementSibling.before(row);
  else if (button.hasAttribute('data-row-down') && row.nextElementSibling) row.nextElementSibling.after(row);
  else if (button.hasAttribute('data-add-link-row')) {
    const links = row.querySelector('[data-ed-links]');
    if (links.children.length >= 6) return showToast('Up to 6 links per person.', true);
    links.insertAdjacentHTML('beforeend', linkRow());
    links.lastElementChild.querySelector('input').focus();
  } else if (button.hasAttribute('data-link-remove')) button.closest('[data-ed-link]').remove();
});
$('actionFields').addEventListener('change', event => { if (event.target.matches('[data-photo-upload]')) uploadCreditPhoto(event.target); });
$('actionFields').addEventListener('input', event => {
  if (event.target.matches('[data-f="photo"]')) {
    const row = event.target.closest('[data-ed-row]');
    row.querySelector('.ed-photo .cc-photo').outerHTML = creditPhoto({ photo: event.target.value.trim(), name: field(row, 'name') });
  }
});
