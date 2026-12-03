const avatarPattern = /^https:\/\/cdn\.discordapp\.com\/(?:avatars\/\d{17,22}\/(?:a_)?[0-9a-f]{32}\.webp\?size=128|embed\/avatars\/[0-5]\.png)$/i;
const organizationLogoHosts = new Set(['cdn.discordapp.com', 'media.discordapp.net', 'avatars.githubusercontent.com']);
let activePage = new AbortController();
let currentOrganization = null;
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
  currentOrganization = null;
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

function logoMarkup(organization) {
  let logo = null;
  try {
    const url = new URL(organization.logo);
    if (url.protocol === 'https:' && !url.port && !url.username && !url.password && !url.hash &&
        organizationLogoHosts.has(url.hostname)) logo = url.href;
  } catch {}
  return `<span class="organization-logo">${initials(organization.name)}${logo ? `<img src="${esc(logo)}"
    alt="" referrerpolicy="no-referrer" data-profile-avatar loading="lazy" decoding="async">` : ''}</span>`;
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
    const organizations = profile.organizations.map(org =>
      `<a class="community-link" data-profile-org href="#/organizations/${org.id}">${esc(org.name)}</a>`).join(', ');
    const privilege = { owner:4, administrator:3, moderator:2, member:1 };
    const canManage = !own && privilege[accountProfile?.role] >= 2 && privilege[accountProfile.role] > privilege[profile.role];
    $('profileDetails').innerHTML = `<div class="profile-summary">
      <span class="badge">${roleLabel(profile.role)}</span><small>@${esc(profile.username)}</small>
      <small>Joined ${esc(new Date(profile.createdAt).toLocaleDateString())}</small></div>
      <dl class="profile-stats">${[['Publications',profile.posts],['Comments',profile.comments],['Messages',profile.messages],['Reputation',profile.reputation]]
        .map(([label,value]) => `<div><dt>${label}</dt><dd>${fmt(value)}</dd></div>`).join('')}</dl>
      <p class="profile-organizations">Organizations · ${organizations || 'None'}</p>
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
  const noun = kind === 'post' ? 'publication' : kind;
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

function publicationCard(post) {
  return `<section class="panel community-record">
    <a class="community-link" href="#/post/${post.id}"><h3>${esc(post.title)}</h3></a>
    <p class="content-text">${esc(post.text)}</p>
    <div class="row community-meta">${personButton(post.author)}${post.organization ? organizationLink(post.organization) : ''}
      ${timeMarkup(post.date)}<small>${voteCounts(post.rating)}</small></div></section>`;
}

function organizationLink(org) {
  return `<a class="organization-link" href="#/organizations/${org.id}">${org.logo ? logoMarkup(org) : ''}<span>${esc(org.name)}</span></a>`;
}

async function loadPublications(node, org, signal, before) {
  const items = await apiGet('posts', { org, before }, { signal });
  if (!node.isConnected || signal.aborted) return;
  itemPage(node, items, publicationCard, 'No publications yet.', last => loadPublications(node, org, signal, last.id), !!before);
}

function showCommunityPosts() {
  pageShell('Publications', communityButton('new-post', 'New publication'), `<div id="communityPosts">${skeleton(3)}</div>`);
  const node = $('communityPosts');
  loadPublications(node, null, activePage.signal).catch(error => pageError(node, error, route));
}

async function showCommunityPost(id, focus) {
  const signal = activePage.signal;
  pageShell('Publication', '', `<div id="publicationBody">${skeleton(3)}</div>`);
  const node = $('publicationBody');
  try {
    await sessionReady;
    const post = await apiGet('posts', { id }, { signal });
    if (!node.isConnected || signal.aborted) return;
    if (post.category || post.archiveId) {
      location.replace(`#/entry/${post.category ? post.id : post.archiveId}${focus ? '/' + focus : ''}`);
      return;
    }
    const own = post.author?.id === accountProfile?.id && !!accountProfile;
    app.innerHTML = `<div class="detail community-page"><p><a class="community-link" href="#/community">← Publications</a></p>
      <section class="panel"><h1>${esc(post.title)}</h1><div class="row community-meta">
        ${personButton(post.author)}${post.organization ? organizationLink(post.organization) : ''}${timeMarkup(post.date)}</div>
        <p class="content-text">${esc(post.text)}</p>
        <div class="row between">${voteControls(post.rating,'post',post.id,'Publication rating')}
          ${own ? `<div class="row">${communityButton('edit-post','Edit')}${communityButton('delete-post','Delete')}</div>` : ''}</div>
      </section>${commentSection(id)}</div>`;
    mountComments(id, focus);
    for (const action of ['edit','delete']) {
      app.querySelector(`[data-community-action="${action}-post"]`)?.addEventListener('click', () =>
        openContentAction(action,'post',post, change => {
          if (signal.aborted) return;
          if (change === 'delete') location.hash = '#/community';
          else route();
        }));
    }
  } catch (error) { pageError(node, error, route); }
}

async function newPublication(organizationId = null) {
  await sessionReady;
  if (!accountProfile) return login();
  const org = currentOrganization;
  const fields = `<label>Title<input name="title" maxlength="120" required autofocus></label>
    <label>Publication<textarea name="text" rows="7" maxlength="5000" required></textarea></label>
    ${organizationId && org ? `<p>Publishing for <b>${esc(org.name)}</b></p>` : ''}`;
  let retry = null;
  openAction('New publication', fields, 'Publish', form => {
    const stamp = JSON.stringify([form.get('title'),form.get('text')]);
    if (retry?.stamp !== stamp) retry = { stamp, id:crypto.randomUUID() };
    return apiWrite('post_create', { title:form.get('title'), text:form.get('text'), organizationId, requestId:retry.id });
  }, post => { showToast('Publication published'); location.hash = '#/post/' + post.id; });
}

function organizationCard(org) {
  return `<section class="panel community-record">
    <h3>${organizationLink(org)}</h3><p class="content-text">${esc(org.description)}</p>
    <div class="row community-meta"><small>Owner</small>${personButton(org.owner)}</div></section>`;
}

async function loadOrganizations(node, signal, after) {
  const rows = await apiGet('organizations', { after }, { signal });
  if (!node.isConnected || signal.aborted) return;
  itemPage(node, rows, organizationCard, 'No organizations yet.', last => loadOrganizations(node,signal,last.id), !!after);
}

function showOrganizations(id) {
  if (id) {
    showOrganization(id);
    return;
  }
  pageShell('Organizations', communityButton('new-org','Create organization'), `<div id="organizationList">${skeleton(3)}</div>`);
  const node = $('organizationList');
  loadOrganizations(node,activePage.signal).catch(error => pageError(node,error,route));
}

function organizationMember(org, item) {
  const manage = org.myRole === 'owner' && item.profile.id !== accountProfile?.id;
  return `<div class="community-line row between">
    <div class="row">${personButton(item.profile)} <span class="badge">${roleLabel(item.role)}</span></div>
    ${manage ? `<div class="row">
      ${communityButton('org-role', item.role === 'manager' ? 'Make member' : 'Make manager', item.profile.id, `data-role="${item.role === 'manager' ? 'member' : 'manager'}"`)}
      ${communityButton('org-transfer','Transfer ownership',item.profile.id,`data-name="${esc(item.profile.name)}"`)}</div>` : ''}
    </div>`;
}

function showOrgMembers(node, org, signal, rows, append) {
  itemPage(node, rows, item => organizationMember(org, item), 'No members.', async last => {
    const page = await apiGet('organizations', { id:org.id, member:last.profile.id }, { signal });
    if (!signal.aborted && node.isConnected) showOrgMembers(node, org, signal, page.members, true);
  }, append);
}

async function showOrganization(id) {
  const signal = activePage.signal;
  pageShell('Organization', '', `<div id="orgPage">${skeleton(3)}</div>`);
  const node = $('orgPage');
  try {
    const org = await apiGet('organizations', { id }, { signal });
    if (!node.isConnected || signal.aborted) return;
    currentOrganization = org;
    const manage = ['owner','manager'].includes(org.myRole);
    node.innerHTML = `<section class="panel org-intro">
      <div class="row">${logoMarkup(org)}<h2>${esc(org.name)}</h2></div>
      <p class="content-text">${esc(org.description)}</p>
      <div class="row community-meta"><small>Owner</small>${personButton(org.owner)}
        ${org.myRole ? `<span class="badge">Your role · ${roleLabel(org.myRole)}</span>` : ''}</div>
      ${org.myRole ? `<div class="row org-actions">
        ${communityButton('new-post','Publish for organization',org.id)}
        ${manage ? communityButton('org-invite','Invite member') : ''}
        ${org.myRole !== 'owner' ? communityButton('org-leave','Leave organization') : ''}</div>` : ''}
    </section>
    <section class="panel"><h2>Members</h2><div id="orgMembers"></div></section>
    <h2>Publications</h2><div id="orgPosts"></div>`;
    showOrgMembers($('orgMembers'), org, signal, org.members, false);
    const list = $('orgPosts');
    itemPage(list,org.posts,publicationCard,'No publications yet.',last => loadPublications(list,org.id,signal,last.id));
  } catch (error) { pageError(node, error, route); }
}

async function createOrganization() {
  await sessionReady;
  if (!accountProfile) return login();
  openAction('Create organization', `<label>Name<input name="name" maxlength="60" minlength="2" required autofocus></label>
    <label>Description<textarea name="text" rows="5" maxlength="1000"></textarea></label>
    <label>Logo URL<input name="logo" type="url" maxlength="400" aria-describedby="logoHelp"></label>
    <small id="logoHelp">Use an HTTPS image from Discord CDN or GitHub Avatars.</small>`, 'Create',
  form => apiWrite('org_create', Object.fromEntries(form)), org => {
    showToast('Organization created');
    location.hash = '#/organizations/' + org.id;
  });
}

function inviteMember(org) {
  openAction('Invite member', `<label>Discord username or display name<input id="personSearch" minlength="2" maxlength="80" autofocus></label>
    <button type="button" class="compact-button" data-community-action="search-person">Search</button>
    <div id="personResults" aria-live="polite"></div>`, 'Send invitation', form => {
    const profileId = form.get('profileId');
    if (!profileId) throw new Error('Select a profile first.');
    return apiWrite('org_invite', { organizationId:org.id, profileId });
  }, () => showToast('Invitation sent'));
}

async function searchPeople() {
  const field = $('personSearch');
  const node = $('personResults');
  if (!field || !node) return;
  const term = field.value.trim();
  if (term.length < 2) { node.textContent = 'Enter at least two characters.'; return; }
  node.innerHTML = skeleton(1);
  try {
    const people = await apiGet('people', { q:term });
    if (!node.isConnected || field.value.trim() !== term) return;
    node.innerHTML = people.length ? people.map(person => `<label class="people-result row">
      <input type="radio" name="profileId" value="${person.id}" required>
      ${avatarMarkup(person)} <span>${esc(person.name)} <small>@${esc(person.username)}</small></span></label>`).join('')
      : '<p>No profiles found.</p>';
  } catch (error) { pageError(node, error); }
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
    href = (data.postId <= 36 ? '#/entry/' : '#/post/') + data.postId + '/' + data.commentId;
  } else if (kind === 'organization_invite' || kind === 'ownership_offer') {
    label = kind === 'organization_invite' ? 'invited you to ' + data.organization : 'offered you ownership of ' + data.organization;
    href = '#/organizations/' + data.organizationId;
  } else label = moderationLabels[data.action] || 'Moderation update';
  const title = href ? `<a class="community-link" href="${esc(href)}" data-notification-read="${note.id}">${esc(label)}</a>` : `<b>${esc(label)}</b>`;
  return `<div class="community-line notification-line ${note.read ? '' : 'unread'}">
    <div class="row">${note.actor ? personButton(note.actor) : ''} ${title} ${timeMarkup(note.date)}</div>
    ${kind === 'moderation' ? `<p class="content-text">${esc(data.reason || '')}
      ${data.expiresAt ? `<small>Until ${timeMarkup(data.expiresAt)}</small>` : data.action === 'ban' ? '<small>Permanent</small>' : ''}
      ${data.role ? `<span class="badge">${roleLabel(data.role)}</span>` : ''}</p>` : ''}
    <div class="row">${note.pending ? communityButton('accept-offer','Accept',data.offerId) + communityButton('decline-offer','Decline',data.offerId) : ''}
    ${!note.read ? communityButton('read-notification','Mark as read',note.id) : ''}</div></div>`;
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
    else {
      const accept = action === 'accept-offer';
      await apiWrite('org_answer', { id:value, accept });
      showToast(accept ? 'Offer accepted' : 'Offer declined');
      if (currentPage() === 'organizations') route();
    }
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
  pageShell('Moderation', '', `<section class="panel"><h2>Open reports</h2><div id="moderationReports">${skeleton()}</div></section>
    <section class="panel"><h2>Action history</h2><div id="moderationLogs">${skeleton()}</div></section>
    <section class="panel"><h2>Accounts</h2><div class="row"><input id="moderationSearch" type="search" aria-label="Discord username or display name" placeholder="Find a profile" maxlength="80">
    ${communityButton('search-account','Search')}</div><div id="moderationPeople" aria-live="polite"></div></section>`);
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
  });
}

async function searchModerationPeople() {
  const input = $('moderationSearch');
  const node = $('moderationPeople');
  if (!node || !input || input.value.trim().length < 2) { showToast('Enter at least two characters.',true); return; }
  const signal = activePage.signal;
  const term = input.value.trim();
  node.innerHTML = skeleton(1);
  try {
    const people = await apiGet('people',{ q:term },{ signal });
    if (signal.aborted || !node.isConnected || term !== input.value.trim()) return;
    node.innerHTML = people.length ? people.map(person => `<div class="community-line row">${personButton(person)}<small>@${esc(person.username)}</small></div>`).join('')
      : '<p>No profiles found.</p>';
  } catch (error) { pageError(node,error); }
}

document.addEventListener('click', event => {
  const profile = event.target.closest('[data-profile-id]');
  if (profile) { openProfile(profile.dataset.profileId); return; }
  if (event.target.closest('[data-profile-org]')) profileDialog.close();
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
  const org = currentOrganization;
  switch (action) {
    case 'new-post': newPublication(value || null); break;
    case 'new-org': createOrganization(); break;
    case 'org-invite': if (org) inviteMember(org); break;
    case 'search-person': searchPeople(); break;
    case 'org-leave':
      if (org) openAction('Leave organization',`<p>Leave ${esc(org.name)}?</p>`,'Leave',
        () => apiWrite('org_leave',{ organizationId:org.id }),() => { showToast('Organization left'); route(); });
      break;
    case 'org-transfer':
      if (org) openAction('Transfer ownership',`<p>Offer ownership of ${esc(org.name)} to ${esc(button.dataset.name)}?
        You will become a manager if they accept.</p>`,'Send offer',
        () => apiWrite('org_transfer',{ organizationId:org.id, profileId:value }),() => showToast('Ownership offer sent'));
      break;
    case 'org-role':
      if (org) openAction('Change organization role',`<p>Set this member’s role to ${roleLabel(button.dataset.role)}?</p>`,'Save',
        () => apiWrite('org_role',{ organizationId:org.id, profileId:value, role:button.dataset.role }),
        () => { showToast('Organization role saved'); route(); });
      break;
    case 'read-notification':
    case 'read-all':
    case 'accept-offer':
    case 'decline-offer':
      applyNotificationAction(action,Number(value));
      break;
    case 'search-account': searchModerationPeople(); break;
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
  if (event.target.id === 'personSearch') { event.preventDefault(); searchPeople(); }
  if (event.target.id === 'moderationSearch') { event.preventDefault(); searchModerationPeople(); }
});

initArchive();
