const pageSize = { chat: 30, comments: 20 };
const emptyRating = Object.freeze({ up: 0, down: 0, selected: 0 });
let archiveRatings = {};
let discussions = null;
let chatTimer = 0;
let swipe = null;
const pendingVotes = new Set();

const entryRating = entry => archiveRatings[entry.id] || null;
const entryScore = entry => {
  const rating = entryRating(entry) || emptyRating;
  return rating.up - rating.down;
};

async function loadArchiveRatings() {
  const gridNode = $('grid');
  if (!gridNode) return;
  try {
    await loadCatalog(true);
    if ($('grid') !== gridNode) return;
    refreshFilters();
    grid();
  } catch {
    if ($('grid') === gridNode) gridNode.innerHTML = '<p class="community-empty">Projects could not be loaded. Please try again.</p>';
  }
}

function voteControls(rating, kind, id, label) {
  return `<div class="vote-controls" role="group" aria-label="${label}">
    ${[1, -1].map(direction => {
      const icon = direction === 1 ? 'up' : 'down';
      const voteLabel = direction === 1 ? 'Like' : 'Dislike';
      const count = rating ? fmt(rating[icon]) : '–';
      return `<button type="button" class="vote-button" data-vote="${kind}" data-index="${id}" data-direction="${direction}"
        aria-label="${voteLabel} (${count})" aria-pressed="${rating?.selected === direction}" ${rating ? '' : 'disabled'}>
        ${ico(icon)}<span data-vote-count aria-hidden="true">${count}</span></button>`;
    }).join('')}
  </div>`;
}

function updatePostRating(id, rating) {
  if (entries.some(entry => entry.id === id)) archiveRatings[id] = rating;
  const group = app.querySelector(`.vote-controls:has([data-vote="post"][data-index="${id}"])`);
  if (!group) return;
  for (const button of group.querySelectorAll('button')) {
    const direction = Number(button.dataset.direction);
    const isUp = direction === 1;
    const count = fmt(isUp ? rating.up : rating.down);
    button.querySelector('[data-vote-count]').textContent = count;
    button.setAttribute('aria-label',`${isUp ? 'Like' : 'Dislike'} (${count})`);
    button.setAttribute('aria-pressed',String(rating.selected === direction));
    button.disabled = pendingVotes.has('post:' + id);
  }
}

function discussionComposer(kind) {
  const isChat = kind === 'chat';
  const label = isChat ? 'Write a message' : 'Write a comment';
  return `<form id="discussionForm" class="comment-form" data-discussion="${kind}">
    <div id="replyPreview" class="reply-preview" hidden>
      <div aria-live="polite"><strong id="replyAuthor"></strong><small id="replySnippet"></small></div>
      <button type="button" class="cancel-reply" data-discussion-action="cancel" aria-label="Cancel reply">${ico('close')}</button>
    </div>
    <textarea id="discussionText" aria-label="${label}" aria-describedby="replyHelp" placeholder="${label}…" maxlength="1000" rows="1" required></textarea>
    <button type="submit" class="comment-send">Send</button>
    <span id="replyHelp" class="sr-only">Swipe right on an item or use its reply button.</span>
  </form>
  <div id="guestGate" class="guest-gate" hidden>
    <span class="guest-gate-text">${ico('discord')}<span id="guestGateText">${isChat ? 'Log in with Discord to chat' : 'Log in with Discord to comment and vote'}</span></span>
    <button type="button" class="discord-login" id="guestGateButton" data-login>Log in</button>
  </div>`;
}

// Guests can read, but writing, replying and voting need a Discord account.
function syncGuestGate() {
  const form = $('discussionForm');
  const gate = $('guestGate');
  if (!form || !gate || !sessionKnown) return;
  const guest = !canUse();
  form.hidden = guest;
  gate.hidden = !guest;
  if (guest && accountProfile) {  // signed in, not verified
    const text = $('guestGateText');
    text.textContent = /chat/.test(text.textContent) ? 'Verify your Discord account to chat' : 'Verify your Discord account to comment and vote';
    $('guestGateButton').textContent = 'Verify';
  }
}

function commentSection() {
  return `<section class="panel comments-panel" aria-labelledby="commentsTitle">
    <div class="row between comments-heading">
      <h2 class="psec-title" id="commentsTitle">Comments <span id="commentCount" class="psec-count" role="status"></span></h2>
      <div class="row comments-tools">
        <select id="commentsSort" aria-label="Sort comments" hidden><option value="new">Newest</option><option value="top">Popular</option></select>
        <button type="button" class="icon-button comments-refresh" data-discussion-action="refresh" aria-label="Refresh" title="Refresh">${ico('refresh')}</button>
      </div>
    </div>
    <div class="discussion-list" id="commentList"></div>
    <button type="button" class="discussion-more compact-button" data-discussion-action="more" hidden>More comments</button>
    ${discussionComposer('comments')}
  </section>`;
}

function chat(anchor) {
  app.innerHTML = `<section class="panel chat-panel" aria-labelledby="chatTitle">
    <div class="row between chat-heading">
      <h1 id="chatTitle">Community chat</h1>
      <span id="connectionStatus" class="connection-status" role="status">Connecting…</span>
    </div>
    <div class="discussion-list chat-feed" id="messages" role="log" aria-label="Chat messages" tabindex="0">
      <div class="chat-history"><button type="button" class="compact-button" data-discussion-action="more" hidden>Older messages</button></div>
      <div id="messageItems"></div>
    </div>
    <div id="chatJump" hidden><a href="#/chat" class="compact-button">Latest messages ↓</a></div>
    ${discussionComposer('chat')}
  </section>`;
  fitChatViewport();
  mountDiscussion('chat', null, anchor);
}

function mountComments(postId, focus) {
  mountDiscussion('comments', postId, focus);
}

function mountDiscussion(kind, postId, focus) {
  const state = discussions = {
    kind, postId, focus, sort: 'new', items: new Map(), order: [], older: false,
    next: null, newest: null, skipped: 0, reply: null, controller: new AbortController(),
    loading: false, ready: false, errors: 0, rendering: null, etag: null, pollKey: null
  };
  updateDiscussionAccount();
  if (state !== discussions) return;
  loadDiscussion(state);
}

function unmountDiscussion() {
  clearTimeout(chatTimer);
  discussions?.controller.abort();
  discussions = null;
  swipe = null;
}

function setChatStatus(state, text, mode) {
  if (state !== discussions) return;
  const status = $('connectionStatus');
  if (!status) return;
  if (status.textContent !== text) status.textContent = text;
  status.dataset.mode = mode;
}

function knownChatIds(state) {
  const ids = state.order;
  if (ids.length <= 100) return ids;
  const feed = $('messages');
  const nodes = $('messageItems').children;
  let lo = 0, hi = nodes.length - 1;
  while (lo < hi) {
    const middle = Math.floor((lo + hi) / 2);
    if (nodes[middle].offsetTop + nodes[middle].offsetHeight < feed.scrollTop) lo = middle + 1;
    else hi = middle;
  }
  return [...new Set([...ids.slice(Math.max(0, lo - 16), lo + 34), ...ids.slice(-50)])].sort((a, b) => a - b);
}

function scheduleChat(state, delay) {
  clearTimeout(chatTimer);
  if (state !== discussions || state.kind !== 'chat' || document.hidden || !navigator.onLine) return;
  chatTimer = setTimeout(() => loadDiscussion(state, state.ready ? 'sync' : 'reset'), delay);
}

async function loadDiscussion(state, mode = 'reset') {
  if (state !== discussions || state.loading) return;
  const isChat = state.kind === 'chat';
  const feed = $(isChat ? 'messages' : 'commentList');
  if (!feed) return;
  const more = app.querySelector('[data-discussion-action="more"]');
  const beforeTop = feed.scrollTop;
  const beforeHeight = feed.scrollHeight;
  const follow = mode === 'reset' || feed.scrollHeight - feed.scrollTop - feed.clientHeight < 85;
  const initial = !state.ready;
  const options = { signal: state.controller.signal };
  state.loading = true;
  more.disabled = true;
  if (initial) $(isChat ? 'messageItems' : 'commentList').innerHTML = skeleton(3);
  let nextDelay = accountProfile ? 7500 : 15000;
  try {
    if (isChat) {
      const params = {};
      if (mode === 'more') params.before = state.next;
      else if (mode === 'reset' && state.focus && state.focus < 2147483647) params.before = state.focus + 1;
      else if (mode === 'sync') {
        if (!state.focus) params.after = state.newest;
        params.known = knownChatIds(state).join(',') || null;
        if (state.focus && state.focus < 2147483647) params.before = state.focus + 1;
      }
      const pollKey = JSON.stringify(params);
      if (mode === 'sync' && pollKey === state.pollKey) options.etag = state.etag;
      const result = await apiGet('chat', params, options);
      if (state !== discussions) return;
      if (!result.notModified) {
        if (mode === 'sync') {
          state.etag = result.etag;
          state.pollKey = pollKey;
        }
        const items = result.data.items.slice(0, pageSize.chat);
        if (mode === 'reset') state.items.clear();
        for (const item of [...result.data.refreshed, ...items]) state.items.set(item.id, item);
        state.order = [...state.items.keys()].sort((a,b) => a - b);
        state.newest = state.order.at(-1);
        if (mode === 'sync' && follow && !state.focus && state.order.length > 300) {
          for (const id of state.order.splice(0,state.order.length - 300)) state.items.delete(id);
          state.older = true;
          state.next = state.order[0];
        }
        if (mode !== 'sync') {
          state.older = result.data.hasMore;
          state.next = state.order[0];
        } else if (!state.focus && result.data.hasMore) nextDelay = 100;
        if (mode === 'sync' && !state.focus && result.data.hasMore && !params.after) {
          state.older = true;
          state.next = state.order[0];
        }
      }
    } else {
      const params = { post: state.postId, sort: state.sort, focus: mode === 'reset' ? state.focus : null };
      if (mode === 'more') {
        params.before = state.sort === 'new' ? state.next : null;
        params.skip = state.sort === 'top' ? state.skipped : null;
      }
      const data = await apiGet('comments', params, options);
      if (state !== discussions) return;
      if (params.sort !== state.sort) return;
      const items = data.items.slice(0, pageSize.comments);
      if (mode !== 'more') {
        state.items.clear();
        state.order = [];
        state.skipped = 0;
      }
      if (data.focus && !items.some(item => item.id === data.focus.id)) items.unshift(data.focus);
      for (const item of items) {
        if (!state.items.has(item.id)) state.order.push(item.id);
        state.items.set(item.id, item);
      }
      state.older = data.hasMore;
      state.next = data.items[Math.min(data.items.length, pageSize.comments) - 1]?.id;
      state.skipped += Math.min(data.items.length, pageSize.comments);
      $('commentCount').textContent = fmt(data.total);
      $('commentCount').setAttribute('aria-label', `${data.total} ${data.total === 1 ? 'comment' : 'comments'}`);
      $('commentsSort').hidden = data.total < 2;
      updatePostRating(state.postId, data.rating);
    }
    // Avoid replacing the DOM when an unchanged poll returns the same rows.
    renderDiscussion(state);
    if (isChat && mode === 'more') feed.scrollTop = beforeTop + (feed.scrollHeight - beforeHeight);
    else if (isChat && follow) feed.scrollTop = feed.scrollHeight;
    if (state.focus && mode === 'reset') {
      const item = app.querySelector(`[data-item="${state.focus}"]`);
      item?.scrollIntoView({block:'center'});
      if (isChat) $('chatJump').hidden = false;
    }
    more.hidden = !state.older;
    state.ready = true;
    state.errors = 0;
    if (isChat) setChatStatus(state, state.focus ? 'Message history' : 'Connected', 'online');
  } catch (error) {
    if (state !== discussions || error.name === 'AbortError') return;
    if (!state.ready) {
      $(isChat ? 'messageItems' : 'commentList').innerHTML = `<div class="community-empty"><p>${esc(error.message)}</p><button type="button" data-discussion-action="refresh">Retry</button></div>`;
    } else if (mode !== 'sync') showToast(error.message, true);
    if (isChat) {
      setChatStatus(state, navigator.onLine ? 'Reconnecting…' : 'Offline', 'offline');
      nextDelay = Math.min(60000, 5000 * 2 ** Math.min(++state.errors, 4));
    }
  } finally {
    state.loading = false;
    more.disabled = false;
    if (state === discussions && isChat) scheduleChat(state, nextDelay);
    if (state === discussions && state.reloadPending) {
      state.reloadPending = false;
      loadDiscussion(state, isChat && state.ready ? 'sync' : 'reset');
    }
  }
}

function refreshDiscussion(state) {
  if (!state || state !== discussions) return;
  state.etag = null;
  state.pollKey = null;
  if (state.loading) state.reloadPending = true;
  else loadDiscussion(state, state.kind === 'chat' && state.ready ? 'sync' : 'reset');
}

function renderDiscussion(state) {
  const isChat = state.kind === 'chat';
  const feed = $(isChat ? 'messageItems' : 'commentList');
  const active = document.activeElement;
  const ordered = state.order.map(id => state.items.get(id));
  const html = ordered.length ? (isChat ? ordered.map(item => discussionItem(state, item)).join('') : threadedComments(state, ordered))
    : isChat ? '<p class="comment-empty">No messages yet.</p>'
      : `<div class="comment-empty comment-empty-card">${ico('comment')}<p>No comments yet.</p><small>Tried it? Tell others how it works.</small></div>`;
  if (html === state.rendering && feed.childElementCount) return;
  const hadFocus = feed.contains(active);
  const activeItem = hadFocus ? active.closest('[data-item]')?.dataset.item : null;
  const activeAction = hadFocus ? active.dataset.discussionAction : null;
  const direction = hadFocus ? active.dataset.direction : null;
  state.rendering = html;
  if (swipe && feed.contains(swipe.item)) swipe = null;
  feed.innerHTML = html;
  if (activeItem) {
    const item = feed.querySelector(`[data-item="${activeItem}"]`);
    const control = [...(item?.querySelectorAll('button') || [])].find(button => activeAction
      ? button.dataset.discussionAction === activeAction
      : direction ? button.dataset.direction === direction : button.hasAttribute('data-profile-id'));
    control?.focus({preventScroll:true});
  }
}

// Replies sit right under the comment they belong to, oldest first, one level deep.
function threadedComments(state, ordered) {
  const byId = new Map(ordered.map(item => [item.id, item]));
  const rootOf = item => {
    let node = item;
    const seen = new Set();
    while (node.replyTo && byId.has(node.replyTo) && !seen.has(node.id)) {
      seen.add(node.id);
      node = byId.get(node.replyTo);
    }
    return node.id;
  };
  const replies = new Map();
  const roots = [];
  for (const item of ordered) {
    const root = rootOf(item);
    if (root === item.id) roots.push(item);
    else replies.set(root, [...(replies.get(root) || []), item]);
  }
  return roots.map(root => {
    const children = (replies.get(root.id) || []).sort((a, b) => Date.parse(a.date) - Date.parse(b.date) || a.id - b.id);
    return `<div class="comment-thread">${discussionItem(state, root)}${children.length
      ? `<div class="comment-replies">${children.map(child => discussionItem(state, child, root.id)).join('')}</div>` : ''}</div>`;
  }).join('');
}

function discussionItem(state, item, threadRoot = null) {
  const kind = state.kind === 'chat' ? 'message' : 'comment';
  const own = !!accountProfile && item.author?.id === accountProfile.id;
  const author = item.author?.name || 'Former member';
  const action = (name, label, body = label) =>
    `<button type="button" class="compact-button" data-discussion-action="${name}" aria-label="${esc(label)}">${body}</button>`;
  const quote = item.reply && item.replyTo !== threadRoot ? `<div class="reply-quote">${item.reply.author ? personButton(item.reply.author) : '<b>Former member</b>'}
    <span>${esc(item.reply.text ?? 'Content removed')}</span></div>` : '';
  return `<div class="discussion-item ${kind === 'message' ? 'chat-message' : 'comment-item'}${threadRoot ? ' comment-reply' : ''}${state.focus === item.id ? ' discussion-focus' : ''}" data-item="${item.id}">
    ${item.deleted ? '<span class="avatar" aria-hidden="true">·</span>' : personButton(item.author, false)}
    <div>
      <div class="comment-meta"><b>${esc(item.deleted ? 'Removed message' : author)}</b>
        ${item.author && !item.deleted ? `${roleBadge(item.author, 'comment-role')}` : ''}
        ${timeMarkup(item.date)} ${item.editedAt && !item.deleted ? '<small>edited</small>' : ''}
      </div>
      ${item.deleted ? '' : `${quote}<p>${esc(item.text)}</p>
        <div class="discussion-actions">
          ${voteControls(item.rating, kind, item.id, kind === 'message' ? 'Message rating' : 'Comment rating')}
          ${action('reply', 'Reply to ' + author, ico('reply'))}
          ${own ? action('edit', 'Edit') + action('delete', 'Delete') : accountProfile ? action('report', 'Report') : ''}
          ${!own && can('content') ? action('moderate', 'Remove') : ''}
        </div>`}
    </div>
  </div>`;
}

function timeMarkup(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const title = esc(date.toLocaleString());
  return `<time datetime="${date.toISOString()}" title="${title}">${title}</time>`;
}

function setDiscussionReply(item, focus = true) {
  const field = $('discussionText');
  if (!field || !discussions) return;
  discussions.reply = item ? { id: item.id, name: item.author?.name || item.name || 'Former member', text: item.text } : null;
  const form = $('discussionForm');
  if (item) {
    form.dataset.replyTo = item.id;
    $('replyAuthor').textContent = 'Replying to ' + discussions.reply.name;
    $('replySnippet').textContent = item.text;
  } else delete form.dataset.replyTo;
  $('replyPreview').hidden = !item;
  if (focus) field.focus({preventScroll:true});
}

function restoreReply(reply) {
  if (Number.isInteger(reply.id) && reply.id > 0 && typeof reply.name === 'string' && typeof reply.text === 'string') {
    setDiscussionReply(reply, false);
  }
}

function updateDiscussionAccount() {
  syncGuestGate();
  if ($('discussionForm')) {
    const state = discussions;
    const field = $('discussionText');
    if (state?.kind === 'comments') field.placeholder = user ? `Comment as ${user}…` : 'Write a comment…';
    if (state?.ready) {
      renderDiscussion(state);
      refreshDiscussion(state);
    }
  } else if ($('grid')) loadArchiveRatings();
}

function fitChatViewport() {
  const viewport = window.visualViewport;
  if (viewport?.scale === 1 && document.body.classList.contains('chat-route')) {
    document.body.style.setProperty('--chat-height', `${Math.floor(viewport.height)}px`);
  }
}
window.visualViewport?.addEventListener('resize', fitChatViewport);

async function changeVote(button) {
  if (!canUse()) return requireLogin(button.dataset.vote === 'message' ? 'react to messages' : 'like or dislike');
  const { vote: kind, index, direction } = button.dataset;
  const itemId = Number(index);
  const state = discussions;
  const group = button.closest('.vote-controls');
  const expected = Number(group.querySelector('[aria-pressed="true"]')?.dataset.direction || 0);
  const choice = Number(direction);
  const pendingKey = kind + ':' + itemId;
  if (pendingVotes.has(pendingKey)) return;
  pendingVotes.add(pendingKey);
  group.querySelectorAll('button').forEach(item => { item.disabled = true; });
  try {
    const rating = await apiWrite('vote', { kind, id: itemId, expected, desired: expected === choice ? 0 : choice });
    if (state !== discussions) return;
    if (kind === 'post') {
      updatePostRating(itemId, rating);
      app.querySelector(`[data-vote="post"][data-index="${itemId}"][data-direction="${choice}"]`)?.focus({preventScroll:true});
    } else {
      const item = state.items.get(itemId);
      if (item) item.rating = rating;
      renderDiscussion(state);
      if (state.loading) refreshDiscussion(state);
    }
  } catch (error) {
    reportActionError(error);
  } finally {
    pendingVotes.delete(pendingKey);
    group.querySelectorAll('button').forEach(item => { item.disabled = false; });
  }
}

app.addEventListener('submit', async event => {
  const form = event.target;
  if (form.id !== 'discussionForm') return;
  event.preventDefault();
  const state = discussions;
  const field = $('discussionText');
  const text = field.value.trim();
  if (!state || !text || form.dataset.sending) return;
  await sessionReady;
  if (state !== discussions || form.dataset.sending) return;
  if (!canUse()) {
    syncGuestGate();
    requireLogin(state.kind === 'chat' ? 'chat' : 'comment');
    return;
  }
  form.dataset.sending = 'true';
  const button = form.querySelector('[type="submit"]');
  button.disabled = true;
  const isChat = state.kind === 'chat';
  const replyTo = state.reply?.id ?? null;
  const stamp = JSON.stringify([text, replyTo]);
  if (state.pending?.stamp !== stamp) state.pending = { stamp, id: crypto.randomUUID() };
  try {
    await apiWrite(isChat ? 'message_create' : 'comment_create',
      { text, replyTo, postId: state.postId, requestId: state.pending.id });
    if (state !== discussions) return;
    if (field.value.trim() === text) { field.value = ''; fitComposer(field); }
    if (state.reply?.id === replyTo) setDiscussionReply(null, false);
    state.pending = null;
    if (isChat && state.focus) location.hash = '#/chat';
    else {
      refreshDiscussion(state);
      if (isChat) $('messages').scrollTop = $('messages').scrollHeight;
    }
  } catch (error) {
    reportActionError(error);
  } finally {
    delete form.dataset.sending;
    button.disabled = false;
  }
});

app.addEventListener('click', event => {
  const vote = event.target.closest('[data-vote]');
  if (vote) {
    changeVote(vote);
    return;
  }
  const button = event.target.closest('[data-discussion-action]');
  const state = discussions;
  if (!button || !state) return;
  const action = button.dataset.discussionAction;
  const item = state.items.get(Number(button.closest('[data-item]')?.dataset.item));
  const kind = state.kind === 'chat' ? 'message' : 'comment';
  if (action === 'refresh') refreshDiscussion(state);
  else if (action === 'more') loadDiscussion(state, 'more');
  else if (action === 'cancel') setDiscussionReply(null);
  else if (item && !item.deleted) {
    if (!accountProfile || (action === 'reply' && !canUse())) requireLogin(kind === 'message' ? 'reply in the chat' : 'reply to comments');
    else if (action === 'reply') setDiscussionReply(item);
    else openContentAction(action, kind, item, () => {
      if (state !== discussions) return;
      refreshDiscussion(state);
    });
  }
});

app.addEventListener('change', event => {
  if (event.target.id !== 'commentsSort' || !discussions) return;
  discussions.sort = event.target.value;
  discussions.focus = null;
  refreshDiscussion(discussions);
});
function fitComposer(field = $('discussionText')) {
  if (!field) return;
  field.style.height = 'auto';
  field.style.height = Math.min(field.scrollHeight + 2, 180) + 'px';
}
app.addEventListener('input', event => {
  if (event.target.id === 'discussionText') fitComposer(event.target);
});
app.addEventListener('keydown', event => {
  if (event.target.id !== 'discussionText' || event.key !== 'Enter' || event.shiftKey || event.isComposing || prefs.enter === false) return;
  if (discussions?.kind === 'chat' && event.target.value.trim()) {
    event.preventDefault();
    $('discussionForm').requestSubmit();
  }
});

app.addEventListener('pointerdown', event => {
  if (swipe || !event.isPrimary || !['touch','pen'].includes(event.pointerType) || event.target.closest('button')) return;
  const item = event.target.closest('[data-item]');
  if (item && !discussions?.items.get(Number(item.dataset.item))?.deleted) {
    swipe = { item, id:event.pointerId, x:event.clientX, y:event.clientY, horizontal:false };
  }
});
app.addEventListener('pointermove', event => {
  if (swipe?.id !== event.pointerId) return;
  const dx = event.clientX - swipe.x;
  const dy = Math.abs(event.clientY - swipe.y);
  if (!swipe.horizontal) {
    if ((dy > 12 && dy >= Math.abs(dx)) || dx < -12) {
      swipe = null;
      return;
    }
    if (dx < 12 || dx <= dy * 1.3) return;
    swipe.horizontal = true;
    swipe.item.setPointerCapture(event.pointerId);
    swipe.item.classList.add('swiping');
  }
  swipe.item.style.setProperty('--swipe-offset', `${Math.min(66, Math.max(0, dx))}px`);
});
function finishSwipe(event) {
  if (swipe?.id !== event.pointerId) return;
  const { item, x, y, horizontal } = swipe;
  const dx = event.clientX - x;
  const dy = Math.abs(event.clientY - y);
  swipe = null;
  item.classList.remove('swiping');
  item.style.removeProperty('--swipe-offset');
  const target = discussions?.items.get(Number(item.dataset.item));
  if (target && event.type === 'pointerup' && horizontal && dx >= 48 && dx >= dy * 1.3) setDiscussionReply(target);
}
app.addEventListener('pointerup', finishSwipe);
app.addEventListener('pointercancel', finishSwipe);
app.addEventListener('lostpointercapture', event => {
  // Touch initially captures the inner text node. Transferring capture to the row
  // emits a lost event for that inner element, while the swipe is still active.
  if (event.target === swipe?.item) finishSwipe(event);
});
document.addEventListener('visibilitychange', () => {
  if (discussions?.kind === 'chat') scheduleChat(discussions, 50);
});
window.addEventListener('online', () => {
  if (discussions?.kind === 'chat') scheduleChat(discussions, 50);
});
window.addEventListener('offline', () => {
  clearTimeout(chatTimer);
  if (discussions?.kind === 'chat') setChatStatus(discussions, 'Offline', 'offline');
});
