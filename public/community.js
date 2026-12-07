const avatarPattern = /^https:\/\/cdn\.discordapp\.com\/(?:avatars\/\d{17,22}\/(?:a_)?[0-9a-f]{32}\.webp\?size=128|embed\/avatars\/[0-5]\.png)$/i;
let activePage = new AbortController();
let profileRequest = null;
let notificationCount = 0;
let notificationTimer = 0;
let notificationView = null;
let actionTask = null;

function apiUrl(action, params = {}) {
  const query = new URLSearchParams({ action });
  for (const [key, value] of Object.entries(params)) if (value != null) query.set(key, value);
  return '/api/community?' + query;
}

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function apiFetch(url, options, timeout) {
  try {
    const limit = AbortSignal.timeout(timeout);
    return await fetch(url, { cache:'no-store', ...options,
      signal: options.signal ? AbortSignal.any([options.signal, limit]) : limit });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new ApiError(503, 'Connection unavailable. Please try again.');
  }
}

async function responseData(response) {
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) {
    throw new ApiError(response.status, data?.error || 'Online services are unavailable. Please try again.');
  }
  return data;
}

async function apiGet(action, params, options = {}) {
  const response = await apiFetch(apiUrl(action, params), {
    signal: options.signal, headers: options.etag ? { 'If-None-Match':options.etag } : {}
  }, 16000);
  if (action !== 'chat') return responseData(response);
  if (response.status === 304) return { notModified:true };
  return { data:await responseData(response), etag:response.headers.get('ETag') };
}

async function apiWrite(action, data) {
  await sessionReady;
  if (!accountProfile || !csrfToken) throw new ApiError(401, 'Sign in to continue.');
  return responseData(await apiFetch(apiUrl(action), {
    method:'POST', headers:{ 'Content-Type':'application/json', 'X-Kubo-CSRF':csrfToken },
    body:JSON.stringify(data)
  }, 27000));
}

function showToast(message, isError = false) {
  const toast = document.createElement('div');
  toast.className = isError ? 'toast toast-error' : 'toast';
  toast.textContent = message;
  const region = $('toastRegion');
  while (region.childElementCount >= 3) region.firstElementChild.remove();
  region.append(toast);
  setTimeout(() => toast.remove(), isError ? 6500 : 3400);
}

function reportActionError(error) {
  if (error.status === 401) {
    if (accountProfile) applyProfile(null);
    login();
  } else showToast(error.message, true);
}

function skeleton(count = 2) {
  return `<div role="status" aria-label="Loading" class="skeleton-list">${'<span class="skeleton" aria-hidden="true"></span>'.repeat(count)}</div>`;
}

// Accepts a profile (custom site roles carry their own name) or an organization role key.
function roleLabel(role) {
  if (role && typeof role === 'object') return role.roleName || roleLabel(role.role);
  return ({ member:'Member', moderator:'Moderator', administrator:'Administrator', owner:'Owner', manager:'Manager' })[role] || 'Member';
}

function roleColor(profile) {
  return /^#[0-9a-f]{6}$/i.test(profile?.roleColor || '') ? profile.roleColor : '#8a8f9e';
}

function roleBadge(profile, extra = '') {
  return `<span class="badge role-badge ${extra}" style="--role:${roleColor(profile)}">${esc(roleLabel(profile))}</span>`;
}

function can(permission) {
  return !!accountProfile?.permissions?.includes(permission);
}

function isOwner() {
  return accountProfile?.role === 'owner';
}

function isModerator() {
  return ['users','reports','content','ban'].some(can);
}

function myRank() {
  return accountProfile?.rank ?? 0;
}

const PERMISSIONS = [
  ['users','View users','See everyone who registered, with their activity'],
  ['reports','Handle reports','See reports and the action history, dismiss or remove'],
  ['content','Remove content','Delete other people’s messages and comments'],
  ['ban','Ban accounts','Ban and unban people with a lower role'],
  ['roles','Assign roles','Give people any role below their own'],
  ['projects','Manage projects','Add, edit and delete catalog projects and files'],
  ['requests','Review requests','See project requests and accept or decline them']
];
const ROLE_COLORS = ['#ff6b6b','#ff9f43','#f5c542','#2de3a0','#4dd0e1','#5c8dff','#a77bff','#ff5fa2','#8a8f9e'];

function colorPicker(value = ROLE_COLORS[5]) {
  const current = /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : ROLE_COLORS[5];
  return `<div class="swatches" role="group" aria-label="Color"><input type="hidden" name="color" value="${current}">
    ${ROLE_COLORS.map(c => `<button type="button" class="swatch" data-swatch="${c}" style="--sw:${c}" aria-label="Color ${c}" aria-pressed="${c === current}"></button>`).join('')}
    <label class="swatch swatch-custom${ROLE_COLORS.includes(current) ? '' : ' on'}" style="--sw:${current}" title="Custom color"><input type="color" data-swatch-custom value="${current}" aria-label="Custom color"></label></div>`;
}

function pickColor(picker, color) {
  picker.querySelector('input[name="color"]').value = color;
  picker.querySelectorAll('[data-swatch]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.swatch === color)));
  const custom = picker.querySelector('.swatch-custom');
  custom.classList.toggle('on', !ROLE_COLORS.includes(color));
  custom.style.setProperty('--sw', color);
}
$('actionFields').addEventListener('click', event => {
  const swatch = event.target.closest('[data-swatch]');
  if (swatch) pickColor(swatch.closest('.swatches'), swatch.dataset.swatch);
});
$('actionFields').addEventListener('input', event => {
  if (event.target.matches('[data-swatch-custom]')) pickColor(event.target.closest('.swatches'), event.target.value.toLowerCase());
});

function currentPage() {
  return location.hash.replace(/^#\/?/, '').split('/')[0];
}

function leaveCommunityPage() {
  unmountDiscussion();
  activePage.abort();
  activePage = new AbortController();
}

function initials(text) {
  return esc(Array.from(text || '?').slice(0, 2).join('').toUpperCase());
}

function avatarMarkup(profile) {
  const avatar = avatarPattern.test(profile?.avatarUrl || '')
    ? `<img src="${esc(profile.avatarUrl)}" alt="" referrerpolicy="no-referrer" data-profile-avatar decoding="async">` : '';
  return `<span class="profile-avatar" aria-hidden="true">${initials(profile?.name)}${avatar}</span>`;
}

function personButton(profile, withName = true) {
  if (!profile) return `<span class="avatar" aria-hidden="true">?</span>${withName ? '<span>Former member</span>' : ''}`;
  return `<button type="button" class="person-button" data-profile-id="${esc(profile.id)}"
    aria-label="View profile for ${esc(profile.name)}" aria-haspopup="dialog">${avatarMarkup(profile)}
    ${withName ? `<span>${esc(profile.name)}</span>` : ''}</button>`;
}

function openProfile(profileId) {
  toggleMenu(false);
  profileRequest?.abort();
  const request = profileRequest = new AbortController();
  const own = accountProfile?.id === profileId;
  const ownData = own ? accountProfile : null;
  $('profileTitle').textContent = own ? 'Your profile' : 'Profile';
  $('profileName').textContent = ownData?.name || '';
  $('profileAvatar').innerHTML = ownData ? avatarMarkup(ownData) : '';
  $('profileDetails').innerHTML = skeleton();
  $('profileLogout').hidden = !own;
  $('profileStatus').hidden = true;
  if (!profileDialog.open) profileDialog.showModal();
  apiGet('profile', { id:profileId }, { signal:request.signal }).then(profile => {
    if (!profileDialog.open || request !== profileRequest) return;
    $('profileAvatar').innerHTML = avatarMarkup(profile);
    $('profileName').textContent = profile.name;
    profileDialog.style.setProperty('--role', roleColor(profile));
    const above = !own && myRank() > (profile.rank ?? 0);
    const actions = [
      above && can('roles') ? hubButton('profile-role', 'key', 'Change role', profileId) : '',
      above && can('ban') ? hubButton('profile-ban', 'ban', 'Ban', profileId, 'danger') : '',
      above && can('ban') ? hubButton('profile-unban', 'check', 'Lift ban', profileId) : ''
    ].join('');
    $('profileDetails').innerHTML = `<div class="profile-summary">${roleBadge(profile)}<small>@${esc(profile.username)}</small>
      <small>Joined ${esc(new Date(profile.createdAt).toLocaleDateString())}</small></div>
      <dl class="profile-stats">${[['Comments',profile.comments,'comment'],['Messages',profile.messages,'message'],['Reputation',profile.reputation,'up']]
        .map(([label,value,icon]) => `<div>${ico(icon)}<dd>${fmt(value)}</dd><dt>${label}</dt></div>`).join('')}</dl>
      ${own ? manageHub() : ''}
      ${actions ? `<div class="hub-actions">${actions}</div>` : ''}`;
  }).catch(error => {
    if (request === profileRequest && !request.signal.aborted && profileDialog.open) {
      $('profileDetails').textContent = error.message;
    }
  });
}
profileDialog.addEventListener('close', () => profileRequest?.abort());

function hubButton(action, icon, label, value = '', tone = '') {
  return `<button type="button" class="hub-action ${tone}" data-community-action="${action}" data-value="${esc(value)}">${ico(icon)}<span>${label}</span></button>`;
}

// The signed-in person's control centre: every tool their role allows, in one place.
function manageHub() {
  const tiles = [
    can('projects') && ['project','plus','Add project','Publish to the archive'],
    can('requests') && ['#/requests','request','Requests','Review what people asked for'],
    can('users') && ['#/accounts','users','Accounts','Activity, roles, bans'],
    can('reports') && ['#/moderation','moderation','Moderation','Reports and history'],
    isOwner() && ['#/roles','key','Roles','Names and permissions'],
    isOwner() && ['filters','tag','Filters','Catalog categories'],
    ['#/settings','settings','Settings','Theme and preferences']
  ].filter(Boolean);
  return `<section class="hub"><h3 class="hub-title">${tiles.length > 1 ? 'Manage' : 'Quick links'}</h3><div class="hub-grid">
    ${tiles.map(([target, icon, title, text]) => `<button type="button" class="hub-tile" data-hub="${esc(target)}"><span class="row-icon">${ico(icon)}</span>
      <span class="hub-text"><b>${title}</b><small>${text}</small></span></button>`).join('')}</div></section>`;
}

function communityButton(action, label, value = '', extra = '') {
  return `<button type="button" class="compact-button" data-community-action="${action}" data-value="${esc(value)}" ${extra}>${label}</button>`;
}

function openAction(title, fields, submitText, run, onSuccess, options = {}) {
  const dialog = $('actionDialog');
  if (dialog.open) return;
  actionTask = { run, onSuccess, keepOpen:!!options.keepOpen };
  dialog.className = 'community-dialog action-dialog' + (options.wide ? ' wide' : '');
  $('actionSubmit').classList.toggle('danger-fill', !!options.danger);
  $('actionTitle').textContent = title;
  $('actionFields').innerHTML = fields;
  $('actionSubmit').textContent = submitText;
  $('actionSubmit').disabled = false;
  $('actionError').hidden = true;
  dialog.showModal();
}

$('actionForm').addEventListener('submit', async event => {
  event.preventDefault();
  if (!actionTask || $('actionSubmit').disabled) return;
  const task = actionTask;
  const fields = new FormData(event.currentTarget);
  $('actionSubmit').disabled = true;
  $('actionError').hidden = true;
  try {
    const result = await task.run(fields);
    if (task === actionTask && $('actionDialog').open && !task.keepOpen) $('actionDialog').close();
    task.onSuccess?.(result);
  } catch (error) {
    if (error.status === 401) {
      if (task === actionTask) $('actionDialog').close();
      reportActionError(error);
    } else if (task === actionTask && $('actionDialog').open) {
      $('actionError').textContent = error.message;
      $('actionError').hidden = false;
    } else showToast(error.message, true);
  } finally {
    if (task === actionTask) $('actionSubmit').disabled = false;
  }
});

const reasonField = '<label>Reason<textarea name="reason" maxlength="300" rows="3" required></textarea></label>';
function openContentAction(action, kind, item, after) {
  const noun = kind;
  const fields = {
    edit: `<label>${noun[0].toUpperCase() + noun.slice(1)}<textarea name="text" rows="5" maxlength="${kind === 'post' ? 5000 : 1000}" required>${esc(item.text)}</textarea></label>`,
    delete: `<p>Delete this ${noun}?</p>`,
    report: reasonField,
    moderate: reasonField
  };
  const title = ({ edit:'Edit', delete:'Delete', report:'Report', moderate:'Remove' })[action] + ' ' + noun;
  openAction(title, fields[action], title, form => {
    const payload = { kind, id:item.id };
    if (action === 'edit') payload.text = form.get('text');
    if (['report','moderate'].includes(action)) payload.reason = form.get('reason');
    return apiWrite(action, payload);
  }, () => {
    showToast(({ edit:'Changes saved', delete:'Content deleted', report:'Report submitted', moderate:'Content removed' })[action]);
    if (action !== 'report') after?.(action);
  });
}

function pageError(node, error, retry) {
  if (error.name === 'AbortError' || !node?.isConnected) return;
  node.innerHTML = `<div class="community-empty"><p>${esc(error.message)}</p></div>`;
  if (retry) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Retry';
    button.addEventListener('click', retry, { once:true });
    node.firstElementChild.append(button);
  }
}

function pageShell(title, extra, content) {
  app.innerHTML = `<div class="detail community-page"><p class="back-row"><a class="back" href="#/">${ico('chevronLeft')}<span>Back to archive</span></a></p>
    <div class="row between community-title"><h1>${title}</h1>${extra}</div>${content}</div>`;
}

function itemPage(node, rows, markup, label, loadMore, append = false) {
  const limit = 20;
  node.querySelector('[data-load-more]')?.remove();
  const visible = rows.slice(0, limit);
  if (!append) node.innerHTML = visible.length ? '' : `<p class="community-empty">${label}</p>`;
  node.insertAdjacentHTML('beforeend', visible.map(markup).join(''));
  if (rows.length > limit) {
    const button = document.createElement('button');
    button.className = 'compact-button list-more';
    button.type = 'button';
    button.dataset.loadMore = '';
    button.textContent = 'Load more';
    button.addEventListener('click', async () => {
      button.disabled = true;
      try { await loadMore(visible.at(-1)); }
      catch (error) { if (node.isConnected) showToast(error.message, true); }
      finally { button.disabled = false; }
    });
    node.append(button);
  }
}

function requireLogin(what) {
  toggleMenu(false);
  $('modalBody').innerHTML = `<div class="login-gate"><span class="login-gate-icon">${ico('discord')}</span>
    <h2>Log in with Discord</h2><p>Log in with your Discord account to ${esc(what)}.</p>
    <button type="button" class="discord-login" data-login>${ico('discord')} Log in with Discord</button></div>`;
  if (!modal.open) modal.showModal();
}

function ago(value) {
  const seconds = Math.max(0, (Date.now() - Date.parse(value)) / 1000);
  if (!Number.isFinite(seconds)) return '';
  if (seconds < 120) return 'just now';
  const units = [[31536000,'year'],[2592000,'month'],[86400,'day'],[3600,'hour'],[60,'minute']];
  const [size, name] = units.find(([size]) => seconds >= size);
  const n = Math.floor(seconds / size);
  return `${n} ${name}${n === 1 ? '' : 's'} ago`;
}

let usersQuery = '';
function userRow(person) {
  const self = person.id === accountProfile?.id;
  const above = !self && myRank() > (person.rank ?? 0);
  const joined = new Date(person.createdAt);
  const online = Date.now() - Date.parse(person.lastSeenAt) < 20 * 60000;
  const actions = [
    above && can('roles') ? `<button type="button" class="pill-button" data-community-action="profile-role" data-value="${esc(person.id)}">${ico('key')}<span>Role</span></button>` : '',
    above && can('ban') ? (person.ban
      ? `<button type="button" class="pill-button" data-community-action="profile-unban" data-value="${esc(person.id)}">${ico('check')}<span>Unban</span></button>`
      : `<button type="button" class="pill-button danger" data-community-action="profile-ban" data-value="${esc(person.id)}">${ico('ban')}<span>Ban</span></button>`) : ''
  ].join('');
  return `<article class="user-card${person.ban ? ' is-banned' : ''}" style="--role:${roleColor(person)}">
    <div class="user-main"><span class="user-avatar${online ? ' online' : ''}">${personButton(person, false)}</span>
      <div class="user-info">
        <div class="user-name"><b>${esc(person.name)}</b>${self ? '<small class="badge">You</small>' : ''}${roleBadge(person)}
          ${person.ban ? `<span class="badge badge-danger" title="${esc(person.ban.reason)}">Banned${person.ban.expiresAt ? ' · until ' + esc(new Date(person.ban.expiresAt).toLocaleDateString()) : ''}</span>` : ''}</div>
        <small class="user-handle">@${esc(person.username)} <span>· ${esc(person.discordId)}</span></small>
      </div></div>
    <div class="user-chips">
      <span title="${esc(joined.toLocaleString())}">${ico('calendar')}${esc(joined.toLocaleDateString())}</span>
      <span class="${online ? 'is-online' : ''}">${ico('clock')}${online ? 'Online' : esc(ago(person.lastSeenAt))}</span>
      <span>${ico('message')}${fmt(person.messages)}</span><span>${ico('comment')}${fmt(person.comments)}</span>
    </div>
    ${actions ? `<div class="user-actions">${actions}</div>` : ''}
  </article>`;
}

async function loadUsers(signal, cursor) {
  const list = $('usersList');
  const data = await apiGet('users', { q:usersQuery || null, before:cursor?.createdAt, beforeId:cursor?.id }, { signal });
  if (signal.aborted || !list?.isConnected) return;
  if (!cursor) {
    $('usersStats').innerHTML = [['Registered',data.total,'users'],['Last 24 hours',data.today,'clock'],['Last 7 days',data.week,'calendar'],['Staff',data.staff,'key']]
      .map(([label, value, icon]) => `<div><span class="stat-icon">${ico(icon)}</span><dd>${fmt(value)}</dd><dt>${label}</dt></div>`).join('');
  }
  itemPage(list, data.users, userRow, usersQuery ? 'No accounts match this search.' : 'No one has registered yet.',
    last => loadUsers(signal, last), !!cursor);
}

async function showUsers() {
  const signal = activePage.signal;
  pageShell('Accounts', isOwner() ? `<a class="pill-button" href="#/roles">${ico('key')}<span>Roles</span></a>` : '', `<dl class="users-stats" id="usersStats"></dl>
    <form class="users-search" role="search" data-users-search><label class="searchfield">${ico('search')}<input id="usersSearch" type="search" aria-label="Search accounts" placeholder="Name, @username or Discord ID" maxlength="80" value="${esc(usersQuery)}"></label>
      <button type="submit" class="white">Search</button></form>
    <p class="users-hint">Everyone who logged in with Discord, newest first. You can manage people whose role is below yours.</p>
    <div id="usersList" class="users-list">${skeleton(4)}</div>`);
  await sessionReady;
  if (signal.aborted) return;
  if (!can('users')) {
    pageShell('Accounts', '', '<p class="panel">Your role does not include viewing accounts.</p>');
    return;
  }
  loadUsers(signal).catch(error => pageError($('usersList'), error, route));
}

function searchUsers() {
  const input = $('usersSearch');
  if (!input) return;
  usersQuery = input.value.trim();
  $('usersList').innerHTML = skeleton(4);
  loadUsers(activePage.signal).catch(error => pageError($('usersList'), error, route));
}

function updateNotificationBadge() {
  const button = $('notificationsButton');
  button.hidden = !accountProfile;
  button.setAttribute('aria-label', notificationCount ? `Notifications, ${notificationCount} unread` : 'Notifications');
  button.innerHTML = ico('bell') + (notificationCount ? `<span aria-hidden="true">${notificationCount > 99 ? '99+' : notificationCount}</span>` : '');
}

function scheduleNotifications(delay = 45000) {
  clearTimeout(notificationTimer);
  if (!accountProfile || document.hidden || !navigator.onLine) return;
  notificationTimer = setTimeout(async () => {
    const viewer = accountProfile;
    try {
      const data = await apiGet('notifications', { count:1 });
      if (accountProfile !== viewer) return;
      notificationCount = data.unread;
      updateNotificationBadge();
    } catch {}
    if (accountProfile === viewer) scheduleNotifications();
  }, delay);
}

const moderationLabels = {
  ban: 'Account banned', unban: 'Ban lifted', set_role: 'Account role changed', resolve: 'Content removed after a report',
  moderate: 'Content removed', report_dismissed: 'Report dismissed',
  project_create: 'Project added', project_update: 'Project edited', project_delete: 'Project deleted',
  category_create: 'Filter added', category_update: 'Filter edited', category_delete: 'Filter deleted',
  role_create: 'Role created', role_update: 'Role edited', role_delete: 'Role deleted'
};
function notificationMarkup(note) {
  const { kind, data } = note;
  let label, href;
  if (kind === 'message_reply') {
    label = 'replied to your message';
    href = '#/chat/' + data.messageId;
  } else if (kind === 'comment_reply') {
    label = 'replied to your comment';
    href = '#/entry/' + data.postId + '/' + data.commentId;
  } else if (kind === 'request_update') {
    label = ({ accepted:'accepted your request', done:'added your request to the archive', declined:'declined your request' })[data.status] || 'updated your request';
  } else if (kind !== 'moderation') return '';
  else label = moderationLabels[data.action] || 'Moderation update';
  const title = href ? `<a class="community-link" href="${esc(href)}" data-notification-read="${note.id}">${esc(label)}</a>` : `<b>${esc(label)}</b>`;
  return `<div class="community-line notification-line ${note.read ? '' : 'unread'}">
    <div class="row">${note.actor ? personButton(note.actor) : ''} ${title} ${timeMarkup(note.date)}</div>
    ${kind === 'request_update' ? `<p class="content-text"><b>${esc(data.title || '')}</b>${data.reason ? ' — ' + esc(data.reason) : ''}</p>` : ''}
    ${kind === 'moderation' ? `<p class="content-text">${esc(data.reason || '')}
      ${data.expiresAt ? `<small>Until ${timeMarkup(data.expiresAt)}</small>` : data.action === 'ban' ? '<small>Permanent</small>' : ''}
      ${data.role ? `<span class="badge">${esc(data.roleName || roleLabel(data.role))}</span>` : ''}</p>` : ''}
    <div class="row">${!note.read ? communityButton('read-notification','Mark as read',note.id) : ''}</div></div>`;
}

async function loadNotifications(view, before) {
  const node = $('notificationsBody');
  const data = await apiGet('notifications', { before }, { signal:view.signal });
  if (view.signal.aborted || view !== notificationView) return;
  notificationCount = data.unread;
  updateNotificationBadge();
  if (!before) {
    node.innerHTML = `<div class="row between notifications-summary"><span>${data.unread} unread</span>
      ${data.unread && data.items[0] ? communityButton('read-all','Mark all as read',data.items[0].id) : ''}</div>
      <div id="notificationItems"></div>`;
  }
  itemPage($('notificationItems'),data.items,notificationMarkup,'No notifications yet.',last => loadNotifications(view,last.id),!!before);
}

function openNotifications() {
  if (!accountProfile) return;
  const dialog = $('notificationsDialog');
  const node = $('notificationsBody');
  notificationView?.abort();
  const view = notificationView = new AbortController();
  node.innerHTML = skeleton(3);
  if (!dialog.open) dialog.showModal();
  loadNotifications(view).catch(error => pageError(node,error,openNotifications));
}
$('notificationsDialog').addEventListener('close', () => notificationView?.abort());
$('notificationsButton').addEventListener('click', openNotifications);
document.addEventListener('visibilitychange', () => scheduleNotifications(document.hidden ? 45000 : 100));
window.addEventListener('online', () => scheduleNotifications(100));
window.addEventListener('offline', () => clearTimeout(notificationTimer));

async function applyNotificationAction(action, value) {
  try {
    if (action === 'read-notification') await apiWrite('read_notifications', { id:value });
    else if (action === 'read-all') await apiWrite('read_notifications', { through:value });
    if ($('notificationsDialog').open) openNotifications();
    else scheduleNotifications(100);
  } catch (error) { reportActionError(error); }
}

function reportRow(report) {
  return `<div class="community-line">
    <div class="row between"><b>${report.kind === 'message' ? 'Message' : 'Comment'} #${report.target}</b>${timeMarkup(report.date)}</div>
    <div class="row community-meta"><small>Reported by</small>${personButton(report.reporter)}
      <small>Author</small>${personButton(report.author)}</div>
    <p class="content-text">${esc(report.text || 'Content removed')}</p>
    <p class="content-text moderation-reason">${esc(report.reason)}</p>
    <div class="row">${communityButton('dismiss-report','Dismiss',report.id)}${communityButton('remove-report','Remove content',report.id)}</div>
  </div>`;
}

function auditRow(log) {
  return `<div class="community-line">
    <div class="row between"><b>${esc(moderationLabels[log.action] || log.action)}</b>${timeMarkup(log.date)}</div>
    <div class="row community-meta">${personButton(log.actor)}${log.target ? `<small>Account</small>${personButton(log.target)}` : ''}</div>
    ${log.data.reason ? `<p class="content-text">${esc(log.data.reason)}</p>` : ''}
    ${log.data.title || log.data.name ? `<small>${esc(log.data.title || log.data.name)}</small>` : ''}
    ${log.data.role || log.data.roleName ? `<span class="badge">${esc(log.data.roleName || roleLabel(log.data.role))}</span>` : ''}
    ${log.data.expiresAt ? `<small>Until ${timeMarkup(log.data.expiresAt)}</small>` : log.action === 'ban' ? '<small>Permanent</small>' : ''}
    ${log.data.id ? `<small>${esc(log.data.kind || 'Content')} #${log.data.id}</small>` : ''}
  </div>`;
}

async function loadModeration(signal, cursor = {}) {
  const [reports, logs] = [$('moderationReports'), $('moderationLogs')];
  try {
    const payload = await apiGet('moderation',cursor,{ signal });
    if (signal.aborted) return;
    if (!cursor.log) itemPage(reports,payload.reports,reportRow,'No open reports.',last => loadModeration(signal,{report:last.id}),!!cursor.report);
    if (!cursor.report) itemPage(logs,payload.logs,auditRow,'No moderation actions yet.',last => loadModeration(signal,{log:last.id}),!!cursor.log);
  } catch (error) {
    if (cursor.report || cursor.log) throw error;
    pageError(reports,error,route);
    if (logs.isConnected) logs.textContent = '';
  }
}

async function showModeration() {
  const signal = activePage.signal;
  pageShell('Moderation', can('users') ? `<a class="pill-button" href="#/users">${ico('users')}<span>Users</span></a>` : '', `<section class="panel"><h2>Open reports</h2><div id="moderationReports">${skeleton()}</div></section>
    <section class="panel"><h2>Action history</h2><div id="moderationLogs">${skeleton()}</div></section>`);
  await sessionReady;
  if (signal.aborted) return;
  if (!can('reports')) {
    pageShell('Moderation', '', '<p class="panel">Your role does not include handling reports.</p>');
    return;
  }
  loadModeration(signal);
}

const BAN_TIMES = [['60','1 hour'],['1440','1 day'],['10080','1 week'],['43200','30 days'],['','Forever']];
async function moderateAccount(action, profileId) {
  const titles = { 'profile-ban':'Ban account', 'profile-unban':'Lift ban', 'profile-role':'Change role' };
  let fields = reasonField;
  if (action === 'profile-ban') {
    fields = `<fieldset class="choice-set"><legend>Duration</legend><div class="choice-chips">${BAN_TIMES.map(([value, label], i) =>
      `<label class="choice-chip"><input type="radio" name="minutes" value="${value}" ${i === 1 ? 'checked' : ''}><span>${label}</span></label>`).join('')}</div></fieldset>` + fields;
  } else if (action === 'profile-role') {
    let roles;
    try { roles = await apiGet('roles'); } catch (error) { reportActionError(error); return; }
    const choices = roles.filter(r => r.key !== 'owner' && r.position < myRank());
    fields = `<fieldset class="choice-set"><legend>New role</legend><div class="role-choices">${choices.map((r, i) =>
      `<label class="role-choice" style="--role:${roleColor({ roleColor:r.color })}"><input type="radio" name="role" value="${esc(r.key)}" ${i === choices.length - 1 ? 'checked' : ''}>
        <span class="role-dot"></span><span class="role-choice-text"><b>${esc(r.name)}</b><small>${r.permissions.length ? r.permissions.map(p => esc(PERMISSIONS.find(x => x[0] === p)?.[1] || p)).join(' · ') : 'No staff permissions'}</small></span></label>`).join('')}</div></fieldset>`
      + (isOwner() ? '<p class="action-note">Create or edit roles on the <a class="community-link" href="#/roles" data-close-dialog>Roles</a> page.</p>' : '') + fields;
  }
  openAction(titles[action],fields,'Confirm',form => {
    const payload = { profileId, reason:form.get('reason') };
    if (action === 'profile-ban') payload.minutes = form.get('minutes') ? Number(form.get('minutes')) : null;
    if (action === 'profile-role' && !form.get('role')) throw new ApiError(400, 'There is no role you can assign.');
    if (action === 'profile-role') payload.role = form.get('role');
    return apiWrite(({ 'profile-ban':'ban','profile-unban':'unban','profile-role':'set_role' })[action],payload);
  }, () => {
    showToast('Moderation action saved');
    if (profileDialog.open) openProfile(profileId);
    if (currentPage() === 'moderation') loadModeration(activePage.signal);
    if (currentPage() === 'accounts') loadUsers(activePage.signal).catch(error => pageError($('usersList'), error, route));
    if (currentPage() === 'users') route();
  });
}

function permissionChips(role) {
  if (role.key === 'owner') return '<span class="perm-chip all">Everything</span>';
  if (!role.permissions.length) return '<span class="perm-chip none">No staff permissions</span>';
  return role.permissions.map(p => `<span class="perm-chip">${esc(PERMISSIONS.find(x => x[0] === p)?.[1] || p)}</span>`).join('');
}

function roleCard(role, index, custom) {
  const tools = role.builtin
    ? `<span class="role-lock" title="Built in">${ico('lock')}</span>`
    : `<div class="role-tools">
        <button type="button" class="icon-button" data-community-action="role-up" data-value="${esc(role.key)}" aria-label="Move ${esc(role.name)} up" ${index === 0 ? 'disabled' : ''}>${ico('arrowUp')}</button>
        <button type="button" class="icon-button" data-community-action="role-down" data-value="${esc(role.key)}" aria-label="Move ${esc(role.name)} down" ${index === custom - 1 ? 'disabled' : ''}>${ico('arrowDown')}</button>
        <button type="button" class="icon-button" data-community-action="role-edit" data-value="${esc(role.key)}" aria-label="Edit ${esc(role.name)}">${ico('pencil')}</button>
        <button type="button" class="icon-button danger" data-community-action="role-delete" data-value="${esc(role.key)}" aria-label="Delete ${esc(role.name)}">${ico('trash')}</button></div>`;
  return `<article class="role-card" style="--role:${roleColor({ roleColor:role.color })}">
    <span class="role-dot" aria-hidden="true"></span>
    <div class="role-info"><div class="role-head"><b>${esc(role.name)}</b><small>${fmt(role.members)} ${role.members === 1 ? 'person' : 'people'}</small></div>
      <div class="perm-chips">${permissionChips(role)}</div></div>${tools}</article>`;
}

let roleList = [];
async function loadRoles(signal) {
  roleList = await apiGet('roles', {}, { signal });
  const node = $('rolesList');
  if (signal?.aborted || !node?.isConnected) return;
  const custom = roleList.filter(r => !r.builtin);
  node.innerHTML = roleList.map(r => roleCard(r, custom.indexOf(r), custom.length)).join('');
}

async function showRoles() {
  const signal = activePage.signal;
  pageShell('Roles', `<button type="button" class="white pill-button" data-community-action="role-new">${ico('plus')}<span>New role</span></button>`,
    `<p class="users-hint">Roles higher in the list can manage the ones below them. Owner always has every permission, Member has none.</p>
    <div id="rolesList" class="roles-list">${skeleton(3)}</div>`);
  await sessionReady;
  if (signal.aborted) return;
  if (!isOwner()) {
    pageShell('Roles', '', '<p class="panel">Only the site owner can manage roles.</p>');
    return;
  }
  loadRoles(signal).catch(error => pageError($('rolesList'), error, route));
}

function editRole(key) {
  const role = roleList.find(r => r.key === key) || { name:'', color:ROLE_COLORS[5], permissions:[] };
  const fields = `<label>Name<input name="name" maxlength="30" required value="${esc(role.name)}" placeholder="e.g. Helper, Uploader"></label>
    <div class="field-label">Color</div>${colorPicker(role.color)}
    <div class="field-label">Permissions</div><div class="settings-list perm-list">${PERMISSIONS.map(([value, title, text]) =>
      `<label class="setting-row"><span class="grow"><b>${title}</b><small>${text}</small></span>
        <input type="checkbox" role="switch" class="switch" name="permissions" value="${value}" ${role.permissions.includes(value) ? 'checked' : ''}></label>`).join('')}</div>`;
  openAction(key ? 'Edit role' : 'New role', fields, key ? 'Save role' : 'Create role', form => apiWrite(key ? 'role_update' : 'role_create', {
    ...(key ? { key } : {}), name:form.get('name'), color:form.get('color'), permissions:form.getAll('permissions')
  }), () => { showToast(key ? 'Role saved' : 'Role created'); refreshRoles(); });
}

function deleteRole(key) {
  const role = roleList.find(r => r.key === key);
  if (!role) return;
  openAction('Delete role', `<p>Delete <b>${esc(role.name)}</b>?${role.members ? ` ${fmt(role.members)} ${role.members === 1 ? 'person goes' : 'people go'} back to Member.` : ''}</p>`,
    'Delete role', () => apiWrite('role_delete', { key }), () => { showToast('Role deleted'); refreshRoles(); }, { danger:true });
}

async function moveRole(key, direction) {
  try { await apiWrite('role_move', { key, direction }); refreshRoles(); }
  catch (error) { reportActionError(error); }
}

function refreshRoles() {
  if (currentPage() === 'roles') loadRoles(activePage.signal).catch(error => pageError($('rolesList'), error, route));
  loadSession();
}

document.addEventListener('click', event => {
  const hub = event.target.closest('[data-hub]');
  if (hub) {
    profileDialog.close();
    const target = hub.dataset.hub;
    if (target === 'project') newProject();
    else if (target === 'filters') manageFilters();
    else location.hash = target;
    return;
  }
  const profile = event.target.closest('[data-profile-id]');
  if (profile) { openProfile(profile.dataset.profileId); return; }
  const noteLink = event.target.closest('[data-notification-read]');
  if (noteLink) {
    $('notificationsDialog').close();
    applyNotificationAction('read-notification',Number(noteLink.dataset.notificationRead));
    return;
  }
  const button = event.target.closest('[data-community-action]');
  if (!button) return;
  const action = button.dataset.communityAction;
  const value = button.dataset.value;
  switch (action) {
    case 'read-notification':
    case 'read-all':
      applyNotificationAction(action,Number(value));
      break;
    case 'users-search': searchUsers(); break;
    case 'role-new': editRole(null); break;
    case 'role-edit': editRole(value); break;
    case 'role-delete': deleteRole(value); break;
    case 'role-up': moveRole(value, 'up'); break;
    case 'role-down': moveRole(value, 'down'); break;
    case 'profile-ban':
    case 'profile-unban':
    case 'profile-role':
      moderateAccount(action,value);
      break;
    case 'dismiss-report':
    case 'remove-report': {
      const dismiss = action === 'dismiss-report';
      const title = dismiss ? 'Dismiss report' : 'Remove reported content';
      openAction(title,reasonField,title,form => apiWrite('resolve',{ id:Number(value), decision:dismiss ? 'dismiss' : 'remove', reason:form.get('reason') }),
        () => { showToast('Report resolved'); if (currentPage() === 'moderation') loadModeration(activePage.signal); });
      break;
    }
  }
});
document.addEventListener('submit', event => {
  if (!event.target.matches('[data-users-search]')) return;
  event.preventDefault();
  searchUsers();
});

initArchive();
