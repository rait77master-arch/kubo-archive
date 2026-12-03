import { createHash } from 'node:crypto';
import { rpc, resolveProfile } from '../server/database.mjs';
import { HttpError, errorResponse, headers, json, requireCsrf, sessionToken } from '../server/http.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const kinds = ['message','comment','post'];
const contentKinds = ['message','comment'];
const logoHosts = new Set(['cdn.discordapp.com','media.discordapp.net','avatars.githubusercontent.com']);

function invalid(field) {
  throw new HttpError(400, `Invalid ${field}.`);
}

function id(value, field = 'ID', optional = true) {
  if (optional && (value === null || value === undefined)) return null;
  if (!['string','number'].includes(typeof value)) invalid(field);
  const n = Number(value);
  if (!/^[1-9][0-9]{0,9}$/.test(String(value)) || n > 2147483647) invalid(field);
  return n;
}

function uuid(value, field = 'profile ID', optional = true) {
  if (optional && (value === null || value === undefined)) return null;
  if (typeof value !== 'string' || !UUID.test(value)) invalid(field);
  return value.toLowerCase();
}

function choice(value, allowed, field) {
  if (!allowed.includes(value)) invalid(field);
  return value;
}

function text(value, field, max, min = 1) {
  if (typeof value !== 'string') invalid(field);
  const clean = value.trim();
  if (clean.length < min || clean.length > max || /\u0000/.test(clean)) invalid(field);
  return clean;
}

function secureLogo(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') invalid('logo URL');
  if (!value.trim()) return null;
  const clean = text(value, 'logo URL', 400);
  let url;
  try { url = new URL(clean); } catch { invalid('logo URL'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash ||
      !logoHosts.has(url.hostname) || url.pathname.length < 2 || url.href.length > 400) invalid('logo URL');
  return url.href;
}

const projectCategories = ['projects','tools','reports','analysis'];

function downloadLink(value) {
  const clean = text(value, 'download link', 500);
  let url;
  try { url = new URL(clean); } catch { invalid('download link'); }
  if (url.protocol !== 'https:' || url.username || url.password || !url.hostname.includes('.') ||
      url.href.length > 500 || /\s/.test(url.href)) invalid('download link');
  return url.href;
}

function projectFields(body) {
  return {
    title: text(body.title, 'title', 120),
    category: choice(body.category, projectCategories, 'category'),
    summary: text(body.summary, 'short description', 200),
    text: text(body.text, 'description', 5000),
    version: text(body.version ?? '', 'version', 40, 0),
    license: text(body.license ?? '', 'license', 40, 0),
    downloadUrl: downloadLink(body.downloadUrl)
  };
}

const projectActions = new Set(['project_create','project_update','project_delete']);

async function parseBody(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '')) {
    throw new HttpError(415, 'JSON is required.');
  }
  if (!request.body) invalid('request body');
  const reader = request.body.getReader();
  const max = 32768;
  const buffer = new Uint8Array(max);
  let offset = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (offset + value.length > max) {
      await reader.cancel();
      throw new HttpError(413, 'The request is too large.');
    }
    buffer.set(value, offset);
    offset += value.length;
  }
  let data;
  try { data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, offset))); }
  catch { invalid('JSON'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) invalid('request body');
  return data;
}

function getQuery(action, q, actor) {
  switch (action) {
    case 'catalog': return ['kubo_catalog', { actor }];
    case 'download': return ['kubo_project_download', { project: id(q.get('id'), 'project ID', false) }];
    case 'chat': {
      const known = q.get('known')?.split(',') || [];
      if (known.length > 100) invalid('chat history');
      const before_id = id(q.get('before'));
      const after_id = id(q.get('after'));
      if (before_id && after_id) invalid('chat page');
      return ['kubo_chat_online', { before_id, after_id, known: known.map(value => id(value, 'message ID', false)) }];
    }
    case 'comments': {
      const sort = choice(q.get('sort') || 'new', ['new','top'], 'sort order');
      const skip_count = q.has('skip') ? id(q.get('skip'), 'offset', false) : 0;
      if (skip_count > 10000 || (sort === 'new' && skip_count)) invalid('offset');
      return ['kubo_comments', { actor, post: id(q.get('post'), 'publication ID', false), sort,
        anchor: id(q.get('before')), skip_count, focus_id: id(q.get('focus')) }];
    }
    case 'profile': return ['kubo_find_profile', { person: uuid(q.get('id'), 'profile ID', false) }];
    case 'posts': return ['kubo_publications', { actor, target: id(q.get('id')), org: uuid(q.get('org'), 'organization ID'),
      before_id: id(q.get('before')) }];
    case 'organizations': return ['kubo_organizations', { actor, org: uuid(q.get('id'), 'organization ID'),
      after_org: uuid(q.get('after'), 'organization cursor'), after_member: uuid(q.get('member'), 'member cursor') }];
    case 'people':
      if (!actor) throw new HttpError(401, 'Sign in to continue.');
      return ['kubo_people', { term: text(q.get('q'), 'search', 80, 2) }];
    case 'notifications': {
      if (!actor) throw new HttpError(401, 'Sign in to continue.');
      return ['kubo_notifications', { actor, before_id: id(q.get('before')), count_only: q.get('count') === '1' }];
    }
    case 'moderation': {
      if (!actor) throw new HttpError(401, 'Sign in to continue.');
      return ['kubo_moderation', { actor, before_report: id(q.get('report')), before_log: id(q.get('log')),
        include_reports: !q.has('log'), include_logs: !q.has('report') }];
    }
    default: throw new HttpError(404, 'Unknown endpoint.');
  }
}

function writeQuery(action, body) {
  const target = () => id(body.id, 'target', false);
  const org = () => uuid(body.organizationId, 'organization ID', false);
  const person = () => uuid(body.profileId, 'profile ID', false);
  const reason = () => text(body.reason, 'reason', 300);
  switch (action) {
    case 'message_create':
    case 'comment_create':
    case 'post_create': {
      const args = { text: text(body.text, 'text', action === 'post_create' ? 5000 : 1000),
        requestId: uuid(body.requestId, 'request ID', false) };
      if (action !== 'post_create') args.replyTo = id(body.replyTo, 'reply');
      if (action === 'comment_create') args.postId = id(body.postId, 'publication ID', false);
      if (action === 'post_create') {
        args.title = text(body.title, 'title', 120);
        args.organizationId = uuid(body.organizationId, 'organization ID');
      }
      return args;
    }
    case 'vote': return { kind: choice(body.kind, kinds, 'content type'), id: target(),
      expected: choice(body.expected, [-1,0,1], 'previous vote'), desired: choice(body.desired, [-1,0,1], 'new vote') };
    case 'edit': {
      const kind = choice(body.kind, kinds, 'content type');
      return { kind, id: target(), text: text(body.text, 'text', kind === 'post' ? 5000 : 1000) };
    }
    case 'delete': return { kind: choice(body.kind, kinds, 'content type'), id: target() };
    case 'report':
    case 'moderate': return { kind: choice(body.kind, contentKinds, 'content type'), id: target(), reason: reason() };
    case 'resolve': return { id: target(), decision: choice(body.decision, ['dismiss','remove'], 'decision'), reason: reason() };
    case 'ban': {
      const args = { profileId: person(), reason: reason() };
      if (body.minutes !== null) {
        args.minutes = id(body.minutes, 'duration', false);
        if (args.minutes > 525600) invalid('duration');
      }
      return args;
    }
    case 'unban': return { profileId: person(), reason: reason() };
    case 'set_role': return { profileId: person(), role: choice(body.role, ['administrator','moderator','member'], 'role'), reason: reason() };
    case 'read_notifications':
      return body.id ? { id: target() } : { through: id(body.through, 'notification ID', false) };
    case 'org_create': return { name: text(body.name, 'name', 60, 2), text: text(body.text ?? '', 'description', 1000, 0),
      logo: secureLogo(body.logo) };
    case 'org_invite':
    case 'org_transfer': return { organizationId: org(), profileId: person() };
    case 'org_leave': return { organizationId: org() };
    case 'org_role': return { organizationId: org(), profileId: person(), role: choice(body.role, ['manager','member'], 'organization role') };
    case 'org_answer': return { id: target(), accept: choice(body.accept, [true,false], 'answer') };
    case 'project_create': return { ...projectFields(body), requestId: uuid(body.requestId, 'request ID', false) };
    case 'project_update': return { id: target(), ...projectFields(body) };
    case 'project_delete': return { id: target() };
    default: throw new HttpError(404, 'Unknown action.');
  }
}

const limits = {
  message_create: [12, 'chat'], comment_create: [10, 'comments'], post_create: [4, 'posts'],
  vote: [48, 'votes'], report: [5, 'reports'], org_invite: [8, 'invitations'],
  org_create: [3, 'org_creation'], read_notifications: [60, 'notifications'],
  project_create: [10, 'projects'], project_update: [20, 'projects'], project_delete: [20, 'projects']
};

function clientKey(request) {
  const address = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
  return 'ip:' + createHash('sha256').update(address).digest('hex').slice(0, 32);
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const action = url.searchParams.get('action');
    try {
      if (request.method === 'GET') {
        const profile = ['chat','download'].includes(action) ? null : (await resolveProfile(request)).profile;
        const [name, args] = getQuery(action, url.searchParams, profile?.id ?? null);
        if (action === 'people' && !await rpc('kubo_limit', { subject_key: profile.id, bucket_key: 'people', maximum: 24, seconds: 60 })) {
          throw new HttpError(429, 'Too many searches. Please wait a minute.');
        }
        if (action === 'download' && !await rpc('kubo_limit', { subject_key: clientKey(request), bucket_key: 'downloads', maximum: 30, seconds: 60 })) {
          throw new HttpError(429, 'Too many downloads. Please wait a minute.');
        }
        if (action === 'chat') args.token = sessionToken(request)?.hash ?? null;
        const data = await rpc(name, args);
        if (action === 'chat') {
          const payload = JSON.stringify(data);
          const tag = '"' + createHash('sha256').update(payload).digest('base64url') + '"';
          const result = headers();
          result.set('ETag', tag);
          if (request.headers.get('If-None-Match') === tag) return new Response(null, { status: 304, headers: result });
          result.set('Content-Type', 'application/json; charset=utf-8');
          return new Response(payload, { headers: result });
        }
        return json(data);
      }
      if (request.method === 'POST') {
        requireCsrf(request, sessionToken(request));
        const args = writeQuery(action, await parseBody(request));
        const { profile } = await resolveProfile(request);
        if (!profile) throw new HttpError(401, 'Your session expired. Sign in again.');
        const [maximum, bucket_key] = limits[action] ?? [25, 'actions'];
        if (!await rpc('kubo_limit', { subject_key: profile.id, bucket_key, maximum, seconds: 60 })) {
          throw new HttpError(429, 'Too many actions. Please wait a minute.');
        }
        const writer = projectActions.has(action) ? 'kubo_project_write' : 'kubo_write';
        return json(await rpc(writer, { actor: profile.id, operation: action, args }));
      }
      return json({ error: 'Method not allowed.' }, 405, { Allow: 'GET, POST' });
    } catch (error) {
      return errorResponse(error);
    }
  }
};
