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
  $('sideNav').innerHTML = `<h4>Menu</h4>${sideLink('#/', 'home', 'Home', 'home')}${sideLink('#/settings', 'settings', 'Settings', 'settings')}${sideLink('#/rules', 'rules', 'Rules', 'rules')}${sideLink('#/users', 'users', 'Users', 'users')}${sideLink('#/credits', 'star', 'Credits', 'credits')}${isOwner() ? sideLink('#/bot', 'moderation', 'Bot', 'bot') : ''}`;
  setActiveTab(currentPage());
}
$('menuButton').addEventListener('click', () => { renderSideMenu(); $('sideMenu').showModal(); });
$('sideMenu').addEventListener('click', event => {
  if (event.target === $('sideMenu')) $('sideMenu').close();
  else if (event.target.closest('a[href^="#/"],[data-project-new],[data-manage-filters],[data-profile-id],[data-login]')) $('sideMenu').close();
});

// ---- home: Discord banner ----
function discordBanner() {
  const channels = ['announcements', 'general', 'drops', 'support'];
  const windows = channels.map((name, k) => `<div class="mw"><div class="mh"><i></i><i></i><i></i><b># ${name}</b></div>${[0, 1, 2].map(j =>
    `<div class="ml"><u></u><div><s class="${j === 0 ? 'h' : ''}" style="width:${j ? 50 + ((k * 3 + j * 7) % 5) * 10 : 40}%"></s><s style="width:${30 + ((k + j) * 13) % 50}%"></s></div></div>`).join('')}</div>`).join('');
  return `<section class="dcb" aria-label="Discord community">
    <div class="dmk" aria-hidden="true"><div class="dpl">${windows}</div></div>
    <div class="dc-body">
      <div class="dc-server"><span class="dc-icon"><img src="/kubo-logo.png" alt="" decoding="async"></span><span class="dc-id"><b data-discord-name>Kubo</b><small>${ico('discord')}Discord server</small></span></div>
      <h2>Join the Kubo <br>Discord server</h2>
      <p>Drops, updates &amp; support — be the first to get new releases.</p>
      <div class="dc-stats" data-discord-stats hidden><span><i class="dc-dot on"></i><b data-discord-online></b> online</span><span><i class="dc-dot"></i><b data-discord-members></b> members</span></div>
    </div>
    <a class="dcta" href="${discordInvite}" target="_blank" rel="noopener noreferrer">${ico('discord')}<span>Join Kubo Discord</span>${ico('link')}</a>
  </section>`;
}
let discordInfo = null;
async function loadDiscordInfo() {
  try {
    if (!discordInfo) {
      const response = await fetch('/api/discord');
      if (!response.ok) return;
      discordInfo = await response.json();
    }
    const banner = document.querySelector('.dcb');
    if (!banner) return;
    const { name, members, online } = discordInfo;
    if (name) banner.querySelector('[data-discord-name]').textContent = name;
    if (members != null) {
      banner.querySelector('[data-discord-members]').textContent = fmt(members);
      banner.querySelector('[data-discord-online]').textContent = online != null ? fmt(online) : '–';
      banner.querySelector('[data-discord-stats]').hidden = false;
    }
  } catch {}
}

function botStat(label, value, note) {
  const shown = value == null || value === '' ? '–' : (typeof value === 'number' ? fmt(value) : esc(String(value)));
  return `<div class="bot-stat"><small>${esc(label)}</small><b>${shown}</b>${note ? `<span>${esc(note)}</span>` : ''}</div>`;
}
async function showBot() {
  const signal = activePage.signal;
  app.innerHTML = `<div class="detail settings-page"><h1>Bot</h1>${skeleton(2)}</div>`;
  await sessionReady;
  if (signal.aborted) return;
  if (!isOwner()) {
    app.innerHTML = `<div class="detail settings-page"><h1>Bot</h1><p class="panel">Only the site owner can manage the bot.</p></div>`;
    return;
  }
  let data;
  try { data = await responseData(await apiFetch('/api/bot', { signal }, 16000)); }
  catch (error) {
    app.innerHTML = `<div class="detail settings-page"><h1>Bot</h1><div class="panel" id="botError"></div></div>`;
    pageError($('botError'), error, route);
    return;
  }
  if (signal.aborted) return;
  const guild = data.guild || {};
  const verified = data.verified || {};
  const bot = data.bot;
  const when = verified.newest ? new Date(verified.newest).toLocaleString() : '';
  app.innerHTML = `<div class="detail settings-page"><h1>Bot</h1>
    <section class="box"><div class="bot-head">${bot?.avatar ? `<img src="${esc(bot.avatar)}" alt="">` : ico('moderation')}<div><b>${esc(bot?.username || 'Kubo bot')}</b><small>${esc(guild.name || 'Discord server')}${data.online === false ? ' · offline' : ''}</small></div></div>
      <div class="bot-grid">
        ${botStat('Verified on Discord', verified.discord, verified.role || 'Verified role')}
        ${botStat('Saved on the site', verified.site, verified.week != null ? `${fmt(verified.week)} this week` : 'Restore list')}
        ${botStat('Members', guild.members, 'Discord server')}
        ${botStat('Online', guild.online, 'Right now')}
      </div>
      ${when ? `<p class="bot-note">Newest site verification: ${esc(when)}</p>` : ''}
      ${data.note ? `<p class="bot-note">${esc(data.note)}</p>` : ''}
    </section>
    ${pingForm(data)}
    ${transferForm(data)}</div>`;
}

function optionList(items, selected, empty) {
  return [`<option value="">${esc(empty)}</option>`].concat(items.map(item =>
    `<option value="${esc(item.id)}"${item.id === selected ? ' selected' : ''}>${esc(item.name)}</option>`)).join('');
}
function pingForm(data) {
  const saved = data.pings || {};
  const channels = Array.isArray(data.channels) ? data.channels : [];
  const roles = Array.isArray(data.roles) ? data.roles : [];
  return `<section class="box"><h2 class="box-title">Pings</h2>
    <p class="page-sub">Pick the channel and the one role mentioned when a project is uploaded. All updates is only for other announcements, not for uploads.</p>
    <form id="pingForm" class="pform">
      <label class="fl"><span>Channel</span><select name="channel">${optionList(channels, saved.channelId, 'No announcements')}</select></label>
      <label class="fl"><span>Ping role <i>uploads only</i></span><select name="uploads">${optionList(roles, saved.uploadsRoleId, 'Nobody')}</select></label>
      <label class="fl"><span>All updates <i>optional</i></span><select name="all">${optionList(roles, saved.allRoleId, 'Nobody')}</select></label>
      <p id="pingStatus" class="bot-note"></p>
      <p id="pingError" class="form-error" role="alert" hidden></p>
      <div class="pff"><button type="submit" class="white">Save</button></div>
    </form></section>`;
}

function transferForm(data) {
  const guilds = Array.isArray(data.guilds) ? data.guilds : [];
  const saved = data.verified?.site;
  const options = ['<option value="">Choose a server the bot is in</option>']
    .concat(guilds.map(guild => `<option value="${esc(guild.id)}">${esc(guild.name)}</option>`)).join('');
  const count = saved == null ? 'people who verified on the website' : `${fmt(saved)} saved ${saved === 1 ? 'member' : 'members'}`;
  return `<section class="box"><h2 class="box-title">Transfer</h2>
    <p class="page-sub">If the Discord server is deleted or banned, move ${count} to a new one. Invite the bot there first. The old server does not need to be online.</p>
    <form id="transferForm" class="pform">
      <label class="fl"><span>Server</span><select name="guild">${options}</select></label>
      <label class="fl"><span>Server ID <i>if it is not in the list</i></span><input name="guildId" inputmode="numeric" maxlength="22" placeholder="17–20 digit ID" autocomplete="off"></label>
      <label class="fl"><span>Verified role ID <i>optional, on the new server</i></span><input name="roleId" inputmode="numeric" maxlength="22" placeholder="Role to give everyone" autocomplete="off"></label>
      <label class="pchk"><input type="checkbox" name="ready"><i>${ico('check')}</i><span>The bot is in that server with Create Invite and Manage Roles</span></label>
      <p id="transferStatus" class="bot-note"></p>
      <p id="transferError" class="form-error" role="alert" hidden></p>
      <div class="pff"><button type="button" id="transferStop" hidden>Stop</button><button type="submit" class="white" id="transferGo">Transfer members</button></div>
    </form></section>`;
}

let transferRun = null;
function transferWait(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); }, { once: true });
  });
}
app.addEventListener('submit', async event => {
  if (event.target.id === 'pingForm') {
    event.preventDefault();
    const form = new FormData(event.target);
    const error = $('pingError');
    error.hidden = true;
    const channelId = String(form.get('channel') || '');
    const allRoleId = String(form.get('all') || '');
    const uploadsRoleId = String(form.get('uploads') || '');
    if (allRoleId && allRoleId === uploadsRoleId) {
      error.hidden = false;
      error.textContent = 'Pick two different roles, or leave one empty.';
      return;
    }
    const button = event.target.querySelector('button');
    button.disabled = true;
    try {
      await responseData(await apiFetch('/api/bot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Kubo-CSRF': csrfToken },
        body: JSON.stringify({ action: 'pings', channelId, allRoleId, uploadsRoleId })
      }, 15000));
      $('pingStatus').textContent = 'Saved. New uploads ping only that role.';
    } catch (failure) {
      error.hidden = false;
      error.textContent = failure?.message || 'Could not save.';
    } finally {
      button.disabled = false;
    }
    return;
  }
  if (event.target.id !== 'transferForm') return;
  event.preventDefault();
  if (transferRun) return;
  const form = new FormData(event.target);
  const error = $('transferError');
  const fail = message => { error.hidden = false; error.textContent = message; };
  error.hidden = true;
  if (!form.get('ready')) return fail('Confirm the bot is already in the new server.');
  const guildId = String(form.get('guildId') || form.get('guild') || '').trim();
  const roleId = String(form.get('roleId') || '').trim();
  if (!/^\d{17,22}$/.test(guildId)) return fail('Choose a server or paste its ID.');
  if (roleId && !/^\d{17,22}$/.test(roleId)) return fail('Role ID must be a Discord ID.');
  const status = $('transferStatus');
  const stop = $('transferStop');
  const go = $('transferGo');
  go.disabled = true;
  stop.hidden = false;
  const ctrl = new AbortController();
  transferRun = ctrl;
  const totals = { added: 0, already: 0, revoked: 0, failed: 0 };
  let after = null;
  const paint = extra => { status.textContent = `Added ${fmt(totals.added)} · already there ${fmt(totals.already)} · lost access ${fmt(totals.revoked)} · failed ${fmt(totals.failed)}${extra || ''}`; };
  try {
    while (!ctrl.signal.aborted) {
      const batch = await responseData(await apiFetch('/api/bot', {
        method: 'POST', signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json', 'X-Kubo-CSRF': csrfToken },
        body: JSON.stringify({ guildId, roleId: roleId || null, after })
      }, 55000));
      for (const key of Object.keys(totals)) totals[key] += Number(batch[key]) || 0;
      if (batch.next) after = batch.next;
      paint();
      if (batch.error) throw new ApiError(400, batch.error);
      if (batch.done) { paint(' · finished'); break; }
      await transferWait(((Number(batch.retry_after) || 0) + 1.5) * 1000, ctrl.signal);
    }
  } catch (failure) {
    if (ctrl.signal.aborted || failure?.name === 'AbortError') paint(' · stopped');
    else fail(failure?.message || 'Transfer failed.');
  } finally {
    transferRun = null;
    if (go?.isConnected) go.disabled = false;
    if (stop?.isConnected) stop.hidden = true;
  }
});
document.addEventListener('click', event => { if (event.target.id === 'transferStop') transferRun?.abort(); });

// ---- dropdowns and whole-card links ----
document.addEventListener('click', event => {
  const sortButton = event.target.closest('#sortButton');
  const drop = $('sortButton')?.closest('.sdrop');
  if (sortButton) { const open = !drop.classList.contains('open'); drop.classList.toggle('open', open); sortButton.setAttribute('aria-expanded', String(open)); return; }
  if (drop && (event.target.closest('[data-sort]') || !event.target.closest('.sdrop'))) { drop.classList.remove('open'); $('sortButton').setAttribute('aria-expanded', 'false'); }
  const hdd = document.querySelector('.hdd');
  const hddButton = event.target.closest('.hdd-button');
  if (hdd && hddButton) { const open = !hdd.classList.contains('open'); hdd.classList.toggle('open', open); hddButton.setAttribute('aria-expanded', String(open)); }
  else if (hdd && (!event.target.closest('.hdd-menu') || event.target.closest('a'))) { hdd.classList.remove('open'); hdd.querySelector('.hdd-button').setAttribute('aria-expanded', 'false'); }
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
  const smallOf = src => typeof cardImage === 'function' ? cardImage(src) : src;
  track.innerHTML = photos.map(src => {
    const small = smallOf(src);
    const pending = small !== src ? ` data-full="${esc(src)}"` : '';
    return `<div class="lb-slide"><img src="${esc(small)}"${pending} alt="" decoding="async" referrerpolicy="no-referrer" draggable="false"></div>`;
  }).join('');
  const fill = i => {
    const img = track.children[i]?.querySelector('img');
    if (img?.dataset.full) { img.src = img.dataset.full; img.removeAttribute('data-full'); }
  };
  const count = () => {
    const i = Math.round(track.scrollLeft / Math.max(track.clientWidth, 1));
    $('lbCount').textContent = photos.length > 1 ? `${i + 1} / ${photos.length}` : '';
    fill(i - 1); fill(i); fill(i + 1);
    return i;
  };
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
        <span class="sd-thumb">${safeImage(e.images[0]) ? `<img src="${esc(cardImage(safeImage(e.images[0])))}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : logoSvg()}</span>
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
  return `<button type="button" class="ucard" data-profile-id="${esc(person.id)}" aria-haspopup="dialog" aria-label="View profile for ${esc(person.name)}" style="--role:${roleColor(person)}">${avatarMarkup(person)}
    <span class="nm"><b>${esc(person.name)}</b><span>${roleBadge(person)}</span><small>Joined ${esc(new Date(person.createdAt).toLocaleDateString())}</small></span>${ico('chevron')}</button>`;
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
  pageShell('Users', '<div class="row" id="usersTools"></div>', `<p class="page-sub" id="membersTotal"></p>
    <label class="searchfield users-filter">${ico('search')}<input id="membersSearch" type="search" aria-label="Search users" placeholder="Search users" maxlength="80" value="${esc(membersQuery)}"></label>
    <div id="membersList" class="ugrid">${skeleton(4)}</div>`);
  await sessionReady;
  if (signal.aborted) return;
  $('usersTools').innerHTML = (can('reports') ? `<a class="pill-button" href="#/moderation">${ico('moderation')}<span>Reports</span></a>` : '')
    + (isOwner() ? `<a class="pill-button" href="#/roles">${ico('key')}<span>Roles</span></a>` : '');
  loadMembers(signal).catch(error => pageError($('membersList'), error, route));
}
app.addEventListener('input', event => {
  if (event.target.id !== 'membersSearch') return;
  membersQuery = event.target.value.trim();
  clearTimeout(membersTimer);
  membersTimer = setTimeout(() => loadMembers(activePage.signal).catch(error => pageError($('membersList'), error, route)), 250);
});
async function editMember(person) {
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
  }, name => {
    showToast(`${person.name} is now ${name}`);
    if (profileDialog.open) openProfile(person.id);
    if (currentPage() === 'users') loadMembers(activePage.signal).catch(() => {});
  });
}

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

// ---- rules and credits: the owner edits both ----
let pageItems = { rules: [], credits: [] };
const editButton = key => isOwner() ? `<button type="button" class="pill-button" data-edit-page="${key}">${ico('pencil')}<span>Edit</span></button>` : '';
function rulesMarkup(items) {
  return items.length ? `<div class="box rules">${items.map((r, i) => `<div class="rule"><span>${String(i + 1).padStart(2, '0')}</span><div><b>${esc(r.title)}</b>${r.text ? `<p>${esc(r.text)}</p>` : ''}</div></div>`).join('')}</div>`
    : '<p class="community-empty">No rules yet.</p>';
}
function creditCard(c) {
  const photo = c.image ? `<span class="profile-avatar"><img src="${esc(c.image)}" alt="" referrerpolicy="no-referrer" decoding="async"></span>`
    : `<span class="profile-avatar">${initials(c.title)}</span>`;
  const body = `${photo}<b>${esc(c.title)}</b>${c.text ? `<p>${esc(c.text)}</p>` : ''}${c.link ? `<small class="cc-link">${ico('link')}${esc(new URL(c.link).hostname)}</small>` : ''}`;
  return c.link ? `<a class="cc cc-linked" href="${esc(c.link)}" target="_blank" rel="noopener noreferrer">${body}</a>` : `<div class="cc">${body}</div>`;
}
async function loadPage(key, signal) {
  const items = await apiGet('page', { key }, { signal });
  pageItems[key] = items;
  return items;
}
async function showRules() {
  const signal = activePage.signal;
  pageShell('Rules', '<span id="pageTools"></span>', `<p class="page-sub">Keep Kubo a good place for everyone.</p><div id="rulesList">${skeleton(3)}</div>`);
  try {
    const items = await loadPage('rules', signal);
    await sessionReady;
    if (signal.aborted || !$('rulesList')) return;
    $('rulesList').innerHTML = rulesMarkup(items);
    $('pageTools').innerHTML = editButton('rules');
  } catch (error) { if (!signal.aborted) pageError($('rulesList'), error, route); }
}
async function showCredits() {
  const signal = activePage.signal;
  pageShell('Credits', '<span id="pageTools"></span>', `<p class="page-sub">The people behind Kubo Archive.</p><div class="cg" id="creditsList">${skeleton(3)}</div>
    <section class="box thanks"><h2 class="box-title">Special thanks</h2><p>Everyone in the Kubo Discord who tests, reports bugs and shares their work.</p></section>`);
  try {
    const items = await loadPage('credits', signal);
    await sessionReady;
    if (signal.aborted || !$('creditsList')) return;
    $('pageTools').innerHTML = editButton('credits');
    if (items.length) { $('creditsList').innerHTML = items.map(creditCard).join(''); return; }
    // No custom credits yet: list the staff.
    let staff = [], cursor = null;
    for (let page = 0; page < 5; page++) {
      const data = await apiGet('members', { before: cursor?.createdAt, beforeId: cursor?.id }, { signal });
      staff = staff.concat(data.members.slice(0, 40).filter(m => m.role !== 'member'));
      if (data.members.length <= 40) break;
      cursor = data.members[39];
    }
    if (signal.aborted || !$('creditsList')) return;
    staff.sort((a, b) => (b.rank ?? 0) - (a.rank ?? 0));
    $('creditsList').innerHTML = staff.map(m => `<div class="cc" style="--role:${roleColor(m)}">${personButton(m, false)}<b>${esc(m.name)}</b>${roleBadge(m)}</div>`).join('')
      || '<p class="community-empty">The team will appear here.</p>';
  } catch (error) { if (!signal.aborted) pageError($('creditsList'), error, route); }
}
function pageRow(key, item = {}) {
  const remove = `<button type="button" class="icon-button danger" data-page-remove aria-label="Remove">${ico('trash')}</button>`;
  if (key === 'rules') return `<div class="pe-row" data-page-row><span class="pe-num"></span><div class="pe-fields">
      <input name="title" maxlength="120" placeholder="Rule" value="${esc(item.title || '')}" aria-label="Rule">
      <textarea name="text" maxlength="400" rows="3" placeholder="Details (optional)" aria-label="Details">${esc(item.text || '')}</textarea></div>${remove}</div>`;
  return `<div class="pe-row" data-page-row><label class="pe-photo" title="Photo"><input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-page-photo hidden>
      <input type="hidden" name="image" value="${esc(item.image || '')}"><span class="profile-avatar">${item.image ? `<img src="${esc(item.image)}" alt="">` : ico('image')}</span></label>
    <div class="pe-fields"><input name="title" maxlength="60" placeholder="Name" value="${esc(item.title || '')}" aria-label="Name">
      <input name="text" maxlength="200" placeholder="Text (optional)" value="${esc(item.text || '')}" aria-label="Text">
      <input name="link" type="url" maxlength="500" placeholder="https://… link (optional)" value="${esc(item.link || '')}" aria-label="Link"></div>${remove}</div>`;
}
function editPage(key) {
  if (!isOwner()) return;
  const names = { rules: ['Edit rules', 'Add rule'], credits: ['Edit credits', 'Add credit'] }[key];
  const fields = `<div class="pe-list" data-page-list="${key}">${pageItems[key].map(item => pageRow(key, item)).join('')}</div>
    <button type="button" class="pill-button" data-page-add="${key}">${ico('plus')}<span>${names[1]}</span></button>`;
  openAction(names[0], fields, 'Save', async () => {
    const rows = [...$('actionFields').querySelectorAll('[data-page-row]')];
    const items = rows.map(row => Object.fromEntries([...row.querySelectorAll('[name]')].map(input => [input.name, input.value.trim()])))
      .filter(item => item.title || item.text || item.link || item.image);
    for (const item of items) {
      if (!item.title) throw new ApiError(400, key === 'rules' ? 'Every rule needs a title.' : 'Every credit needs a name.');
      if (item.link && !/^https:\/\//i.test(item.link)) throw new ApiError(400, 'Links must start with https://');
    }
    return apiWrite('page_update', { key, items });
  }, () => { showToast('Saved'); route(); }, { wide: true });
}
document.addEventListener('click', event => {
  const edit = event.target.closest('[data-edit-page]');
  if (edit) return editPage(edit.dataset.editPage);
  const add = event.target.closest('[data-page-add]');
  if (add) {
    const list = $('actionFields').querySelector('[data-page-list]');
    const most = 40;
    if (list.children.length >= most) return showToast(`Up to ${most} items.`, true);
    list.insertAdjacentHTML('beforeend', pageRow(add.dataset.pageAdd));
    list.lastElementChild.querySelector('input[name="title"]').focus();
    return;
  }
  const remove = event.target.closest('[data-page-remove]');
  if (remove) remove.closest('[data-page-row]').remove();
});
$('actionFields').addEventListener('change', async event => {
  const input = event.target;
  if (!input.matches('[data-page-photo]') || !input.files.length) return;
  const label = input.closest('.pe-photo'), file = input.files[0];
  label.classList.add('loading');
  try {
    const photo = await preparePhoto(file);
    if (!PHOTO_TYPES.includes(photo.type)) throw new ApiError(415, 'Use a PNG, JPEG, WebP or GIF photo.');
    if (photo.size > 4 * 1024 * 1024) throw new ApiError(413, 'The photo must be 4 MB or smaller.');
    await sessionReady;
    const response = await apiFetch(apiUrl('image_upload'), { method: 'POST', headers: { 'Content-Type': photo.type, 'X-Kubo-CSRF': csrfToken }, body: photo }, 60000);
    const { url } = await responseData(response);
    label.querySelector('input[name="image"]').value = url;
    label.querySelector('.profile-avatar').innerHTML = `<img src="${esc(url)}" alt="">`;
  } catch (error) { showToast(error.message, true); }
  finally { label.classList.remove('loading'); input.value = ''; }
});
