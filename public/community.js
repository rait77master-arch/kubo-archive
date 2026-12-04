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

function roleLabel(role) {
  return ({ member:'Member', moderator:'Moderator', administrator:'Administrator', owner:'Owner', manager:'Manager' })[role] || 'Member';
}

function isModerator() {
  return ['owner','administrator','moderator'].includes(accountProfile?.role);
}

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
    const privilege = { owner:4, administrator:3, moderator:2, member:1 };
    const canManage = !own && privilege[accountProfile?.role] >= 2 && privilege[accountProfile.role] > privilege[profile.role];
    $('profileDetails').innerHTML = `<div class="profile-summary">
      <span class="badge">${roleLabel(profile.role)}</span><small>@${esc(profile.username)}</small>
      <small>Joined ${esc(new Date(profile.createdAt).toLocaleDateString())}</small></div>
      <dl class="profile-stats">${[['Comments',profile.comments],['Messages',profile.messages],['Reputation',profile.reputation]]
        .map(([label,value]) => `<div><dt>${label}</dt><dd>${fmt(value)}</dd></div>`).join('')}</dl>
      ${canManage ? `<div class="row profile-actions">
        ${communityButton('profile-ban', 'Ban', profileId)}
        ${communityButton('profile-unban', 'Lift ban', profileId)}
        ${privilege[accountProfile.role] >= 3 ? communityButton('profile-role', 'Change role', profileId) : ''}</div>` : ''}`;
  }).catch(error => {
    if (request === profileRequest && !request.signal.aborted && profileDialog.open) {
      $('profileDetails').textContent = error.message;
    }
  });
}
profileDialog.addEventListener('close', () => profileRequest?.abort());

function communityButton(action, label, value = '', extra = '') {
  return `<button type="button" class="compact-button" data-community-action="${action}" data-value="${esc(value)}" ${extra}>${label}</button>`;
}

function openAction(title, fields, submitText, run, onSuccess) {
  const dialog = $('actionDialog');
  if (dialog.open) return;
  actionTask = { run, onSuccess };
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
    if (task === actionTask && $('actionDialog').open) $('actionDialog').close();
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
  app.innerHTML = `<div class="detail community-page"><p><a class="community-link" href="#/">← Back to archive</a></p>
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

const rank = { owner:4, administrator:3, moderator:2, member:1 };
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
  const mine = rank[accountProfile?.role] || 0;
  const self = person.id === accountProfile?.id;
  const canModerate = !self && mine >= 2 && mine > (rank[person.role] || 0);
  const joined = new Date(person.createdAt);
  return `<div class="user-row${person.ban ? ' is-banned' : ''}">
    <div class="user-main">${personButton(person, false)}
      <div class="user-info">
        <div class="row user-name"><b>${esc(person.name)}</b>${self ? '<small class="badge">You</small>' : ''}
          <span class="badge role-${esc(person.role)}">${roleLabel(person.role)}</span>
          ${person.ban ? `<span class="badge badge-danger" title="${esc(person.ban.reason)}">Banned${person.ban.expiresAt ? ' · until ' + esc(new Date(person.ban.expiresAt).toLocaleDateString()) : ''}</span>` : ''}</div>
        <small class="user-handle">@${esc(person.username)} · ID ${esc(person.discordId)}</small>
        <small class="user-meta"><span title="${esc(joined.toLocaleString())}">Registered ${esc(joined.toLocaleDateString())}</span>
          <span>Seen ${esc(ago(person.lastSeenAt))}</span><span>${fmt(person.messages)} messages</span><span>${fmt(person.comments)} comments</span></small>
      </div></div>
    ${canModerate ? `<div class="row user-actions">
      ${mine >= 3 ? communityButton('profile-role', 'Role', person.id) : ''}
      ${person.ban ? communityButton('profile-unban', 'Lift ban', person.id) : communityButton('profile-ban', 'Ban', person.id)}</div>` : ''}
  </div>`;
}

async function loadUsers(signal, cursor) {
  const list = $('usersList');
  const data = await apiGet('users', { q:usersQuery || null, before:cursor?.createdAt, beforeId:cursor?.id }, { signal });
  if (signal.aborted || !list?.isConnected) return;
  if (!cursor) {
    $('usersStats').innerHTML = [['Registered',data.total],['Last 24 hours',data.today],['Last 7 days',data.week],['Staff',data.staff]]
      .map(([label, value]) => `<div><dt>${label}</dt><dd>${fmt(value)}</dd></div>`).join('');
  }
  itemPage(list, data.users, userRow, usersQuery ? 'No accounts match this search.' : 'No one has registered yet.',
    last => loadUsers(signal, last), !!cursor);
}

async function showUsers() {
  const signal = activePage.signal;
  pageShell('Users', '', `<dl class="profile-stats users-stats" id="usersStats"></dl>
    <div class="row users-search"><input id="usersSearch" type="search" aria-label="Search accounts" placeholder="Name, @username or Discord ID" maxlength="80" value="${esc(usersQuery)}">
      ${communityButton('users-search','Search')}</div>
    <p class="users-hint">Everyone who has logged in with Discord, newest first. Owners and administrators can change roles; staff can ban accounts below their own rank.</p>
    <section class="panel users-panel"><div id="usersList">${skeleton(4)}</div></section>`);
  await sessionReady;
  if (signal.aborted) return;
  if (!isModerator()) {
    pageShell('Users', '', '<p class="panel">Moderator access is required.</p>');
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
  moderate: 'Content removed', report_dismissed: 'Report dismissed'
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
  } else if (kind !== 'moderation') return '';
  else label = moderationLabels[data.action] || 'Moderation update';
  const title = href ? `<a class="community-link" href="${esc(href)}" data-notification-read="${note.id}">${esc(label)}</a>` : `<b>${esc(label)}</b>`;
  return `<div class="community-line notification-line ${note.read ? '' : 'unread'}">
    <div class="row">${note.actor ? personButton(note.actor) : ''} ${title} ${timeMarkup(note.date)}</div>
    ${kind === 'moderation' ? `<p class="content-text">${esc(data.reason || '')}
      ${data.expiresAt ? `<small>Until ${timeMarkup(data.expiresAt)}</small>` : data.action === 'ban' ? '<small>Permanent</small>' : ''}
      ${data.role ? `<span class="badge">${roleLabel(data.role)}</span>` : ''}</p>` : ''}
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
    ${log.data.role ? `<span class="badge">${roleLabel(log.data.role)}</span>` : ''}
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
  pageShell('Moderation', '<a class="compact-button" href="#/users">Users</a>', `<section class="panel"><h2>Open reports</h2><div id="moderationReports">${skeleton()}</div></section>
    <section class="panel"><h2>Action history</h2><div id="moderationLogs">${skeleton()}</div></section>`);
  await sessionReady;
  if (signal.aborted) return;
  if (!isModerator()) {
    pageShell('Moderation', '', '<p class="panel">Moderator access is required.</p>');
    return;
  }
  loadModeration(signal);
}

function moderateAccount(action, profileId) {
  const role = accountProfile?.role;
  const titles = { 'profile-ban':'Ban account', 'profile-unban':'Lift ban', 'profile-role':'Change role' };
  let fields = reasonField;
  if (action === 'profile-ban') {
    fields = '<label>Duration in minutes<input type="number" name="minutes" min="1" max="525600" placeholder="Leave blank for permanent"></label>' + fields;
  } else if (action === 'profile-role') {
    fields = `<label>Role<select name="role"><option value="member">Member</option><option value="moderator">Moderator</option>
      ${role === 'owner' ? '<option value="administrator">Administrator</option>' : ''}</select></label>` + fields;
    fields = `<p class="action-note">Moderators can remove content and ban members. Administrators can also publish projects and assign moderators.</p>` + fields;
  }
  openAction(titles[action],fields,'Confirm',form => {
    const payload = { profileId, reason:form.get('reason') };
    if (action === 'profile-ban') payload.minutes = form.get('minutes') ? Number(form.get('minutes')) : null;
    if (action === 'profile-role') payload.role = form.get('role');
    return apiWrite(({ 'profile-ban':'ban','profile-unban':'unban','profile-role':'set_role' })[action],payload);
  }, () => {
    showToast('Moderation action saved');
    if (profileDialog.open) openProfile(profileId);
    if (currentPage() === 'moderation') loadModeration(activePage.signal);
    if (currentPage() === 'users') loadUsers(activePage.signal).catch(error => pageError($('usersList'), error, route));
  });
}

document.addEventListener('click', event => {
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
document.addEventListener('keydown', event => {
  if (event.key !== 'Enter' || event.isComposing) return;
  if (event.target.id === 'usersSearch') { event.preventDefault(); searchUsers(); }
});

initArchive();
