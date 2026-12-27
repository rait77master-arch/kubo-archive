import { createHash, randomBytes } from 'node:crypto';
import { rpc, resolveProfile, uploadImage } from '../server/database.mjs';
import { HttpError, appOrigin, errorResponse, headers, json, requireCsrf, sessionToken } from '../server/http.mjs';
import { MAX_FILE_SIZE, presign, putObject, r2Config, safeFileName, storedFileKey } from '../server/r2.mjs';
import { makeThumb, thumbKeyFor } from '../server/thumbs.mjs';
import { withPaths } from '../server/paths.mjs';
import { announceProject } from '../server/announce.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const kinds = ['message','comment','post'];
const contentKinds = ['message','comment'];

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

function httpsLink(value, field) {
  const clean = text(value, field, 500);
  let url;
  try { url = new URL(clean); } catch { invalid(field); }
  if (url.protocol !== 'https:' || url.username || url.password || !url.hostname.includes('.') ||
      url.href.length > 500 || /\s/.test(url.href)) invalid(field);
  return url.href;
}

function list(value, field, max) {
  if (!Array.isArray(value) || value.length > max) invalid(field);
  return value;
}

function projectFields(body) {
  const links = list(body.links, 'download links', 10).map(link => {
    if (!link || typeof link !== 'object') invalid('download link');
    const clean = { label: text(link.label || 'Download', 'link name', 40), url: httpsLink(link.url, 'download link') };
    if (link.size !== undefined && link.size !== null) {
      if (!Number.isInteger(link.size) || link.size < 0 || link.size > 53687091200) invalid('file size');
      clean.size = link.size;
    }
    return clean;
  });
  if (!links.length) invalid('download links');
  return {
    title: text(body.title, 'title', 120),
    category: text(body.category, 'filter', 30),
    summary: text(body.summary, 'short description', 200),
    text: text(body.text, 'description', 5000),
    version: text(body.version ?? '', 'version', 40, 0),
    license: text(body.license ?? '', 'license', 40, 0),
    links,
    images: list(body.images ?? [], 'photos', 8).map(image => httpsLink(image, 'photo link'))
  };
}

// Rules: a title and optional details. Credits: a name, optional text, photo and link.
// Verify: the first item is the heading, text, background photo and icon.
function pageItems(body) {
  const key = choice(body.key, ['rules','credits','verify'], 'page');
  const items = list(body.items, 'items', key === 'verify' ? 8 : 40).map(item => {
    if (!item || typeof item !== 'object') invalid('item');
    if (key === 'rules') return { title: text(item.title, 'rule', 120), text: text(item.text ?? '', 'rule details', 400, 0) };
    if (key === 'verify') return { title: text(item.title, 'title', 80), text: text(item.text ?? '', 'text', 400, 0),
      image: item.image ? httpsLink(item.image, 'photo') : '', icon: item.icon ? httpsLink(item.icon, 'icon') : '' };
    const clean = { title: text(item.title, 'name', 60), text: text(item.text ?? '', 'credit text', 200, 0) };
    clean.image = item.image ? httpsLink(item.image, 'photo') : '';
    clean.link = item.link ? httpsLink(item.link, 'link') : '';
    return clean;
  });
  return { key, items };
}

function categorySlug(name) {
  const slug = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24);
  return (slug.length >= 2 ? slug : 'filter') + '-' + randomBytes(3).toString('hex');
}

const imageTypes = {
  'image/png': [[0x89,0x50,0x4e,0x47], 'png'],
  'image/jpeg': [[0xff,0xd8,0xff], 'jpg'],
  'image/gif': [[0x47,0x49,0x46,0x38], 'gif'],
  'image/webp': [[0x52,0x49,0x46,0x46], 'webp']
};

async function readImage(request) {
  const type = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!imageTypes[type]) throw new HttpError(415, 'Use a PNG, JPEG, WebP or GIF image.');
  if (!request.body) invalid('photo');
  const max = 4 * 1024 * 1024;
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      throw new HttpError(413, 'The photo must be 4 MB or smaller.');
    }
    chunks.push(value);
  }
  const bytes = Buffer.concat(chunks);
  const [magic, extension] = imageTypes[type];
  const webp = type !== 'image/webp' || bytes.subarray(8, 12).toString('latin1') === 'WEBP';
  if (bytes.length < 12 || !magic.every((byte, i) => bytes[i] === byte) || !webp) invalid('photo');
  return { bytes, type, extension };
}

const projectActions = new Set(['project_create','project_update','project_delete','category_create','category_update','category_delete']);
const roleActions = new Set(['role_create','role_update','role_delete','role_move']);
const PERMISSIONS = ['users','reports','content','ban','roles','projects','requests'];
const requestActions = new Set(['request_create','request_review']);
const ROLE_KEY = /^[a-z0-9][a-z0-9-]{0,39}$/;

function color(value) {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : invalid('color');
}

function roleKey(value) {
  if (typeof value !== 'string' || !ROLE_KEY.test(value)) invalid('role');
  return value;
}

function roleFields(body) {
  const permissions = list(body.permissions ?? [], 'permissions', PERMISSIONS.length)
    .map(item => choice(item, PERMISSIONS, 'permission'));
  return { name: text(body.name, 'role name', 30), color: color(body.color), permissions: [...new Set(permissions)] };
}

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
    case 'page': return ['kubo_page', { page_key: choice(q.get('key'), ['rules','credits','verify'], 'page') }];
    case 'download': {
      const link = q.has('link') ? Number(q.get('link')) : 0;
      if (!Number.isInteger(link) || link < 0 || link > 9) invalid('download link');
      return ['kubo_project_download', { project: id(q.get('id'), 'project ID', false), link }];
    }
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
      return ['kubo_comments', { actor, post: id(q.get('post'), 'project ID', false), sort,
        anchor: id(q.get('before')), skip_count, focus_id: id(q.get('focus')) }];
    }
    case 'profile': return ['kubo_find_profile', { person: uuid(q.get('id'), 'profile ID', false) }];
    case 'roles': {
      if (!actor) throw new HttpError(401, 'Sign in to continue.');
      return ['kubo_roles', { actor }];
    }
    case 'users': {
      if (!actor) throw new HttpError(401, 'Sign in to continue.');
      const before = q.get('before');
      if (before && (!/^\d{4}-\d\d-\d\dT[\d:.]+(?:Z|[+-]\d\d:\d\d)$/.test(before) || !Number.isFinite(Date.parse(before)))) invalid('user cursor');
      if (!before !== !q.get('beforeId')) invalid('user cursor');
      return ['kubo_users', { actor, term: q.get('q') ? text(q.get('q'), 'search', 80, 1) : null,
        before_joined: before || null, before_id: uuid(q.get('beforeId'), 'user cursor') }];
    }
    case 'members': {
      const before = q.get('before');
      if (before && (!/^\d{4}-\d\d-\d\dT[\d:.]+(?:Z|[+-]\d\d:\d\d)$/.test(before) || !Number.isFinite(Date.parse(before)))) invalid('member cursor');
      if (!before !== !q.get('beforeId')) invalid('member cursor');
      return ['kubo_members', { term: q.get('q') ? text(q.get('q'), 'search', 80, 1) : null,
        before_joined: before || null, before_id: uuid(q.get('beforeId'), 'member cursor') }];
    }
    case 'requests': {
      if (!actor) throw new HttpError(401, 'Sign in to continue.');
      return ['kubo_requests', { actor, status_filter: choice(q.get('status') || 'new', ['new','accepted','done','declined'], 'status'),
        before_id: id(q.get('before')) }];
    }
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
  const person = () => uuid(body.profileId, 'profile ID', false);
  const reason = () => text(body.reason, 'reason', 300);
  switch (action) {
    case 'message_create':
    case 'comment_create': {
      const args = { text: text(body.text, 'text', 1000), requestId: uuid(body.requestId, 'request ID', false),
        replyTo: id(body.replyTo, 'reply') };
      if (action === 'comment_create') args.postId = id(body.postId, 'project ID', false);
      return args;
    }
    case 'vote': return { kind: choice(body.kind, kinds, 'content type'), id: target(),
      expected: choice(body.expected, [-1,0,1], 'previous vote'), desired: choice(body.desired, [-1,0,1], 'new vote') };
    case 'edit': return { kind: choice(body.kind, contentKinds, 'content type'), id: target(), text: text(body.text, 'text', 1000) };
    case 'delete': return { kind: choice(body.kind, contentKinds, 'content type'), id: target() };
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
    case 'set_role': return { profileId: person(), role: roleKey(body.role), reason: reason() };
    case 'role_create': return { key: 'r-' + randomBytes(5).toString('hex'), ...roleFields(body) };
    case 'role_update': return { key: roleKey(body.key), ...roleFields(body) };
    case 'role_delete': return { key: roleKey(body.key) };
    case 'role_move': return { key: roleKey(body.key), direction: choice(body.direction, ['up','down'], 'direction') };
    case 'read_notifications':
      return body.id ? { id: target() } : { through: id(body.through, 'notification ID', false) };
    case 'request_create': return {
      title: text(body.title, 'title', 80, 4),
      category: text(body.category ?? '', 'category', 30, 0),
      description: text(body.description ?? '', 'description', 400, 0),
      link: body.link ? httpsLink(body.link, 'link') : ''
    };
    case 'request_review': return { id: target(), status: choice(body.status, ['new','accepted','done','declined'], 'status'),
      reason: text(body.reason ?? '', 'reason', 140, 0) };
    case 'page_update': return pageItems(body);
    case 'profile_update': return { displayName: text(body.displayName ?? '', 'display name', 32, 0), bio: text(body.bio ?? '', 'bio', 160, 0) };
    case 'project_create': return { ...projectFields(body), requestId: uuid(body.requestId, 'request ID', false) };
    case 'project_update': return { id: target(), ...projectFields(body) };
    case 'project_delete': return { id: target() };
    case 'category_create': {
      const name = text(body.name, 'filter name', 30);
      return { name, color: color(body.color), slug: categorySlug(name) };
    }
    case 'category_update': {
      if (typeof body.slug !== 'string' || !/^[a-z0-9][a-z0-9-]{0,29}$/.test(body.slug)) invalid('filter');
      return { slug: body.slug, name: text(body.name, 'filter name', 30), color: color(body.color) };
    }
    case 'category_delete': {
      if (typeof body.slug !== 'string' || !/^[a-z0-9][a-z0-9-]{0,29}$/.test(body.slug)) invalid('filter');
      return { slug: body.slug };
    }
    default: throw new HttpError(404, 'Unknown action.');
  }
}

// Chat, comments, votes (and downloads, above) need a verified member.
const verifiedActions = new Set(['message_create', 'comment_create', 'vote']);

const limits = {
  message_create: [12, 'chat'], comment_create: [10, 'comments'],
  vote: [48, 'votes'], report: [5, 'reports'], read_notifications: [60, 'notifications'],
  project_create: [10, 'project_create'], project_update: [30, 'project_edit'], project_delete: [30, 'project_edit'],
  category_create: [20, 'categories'], category_update: [30, 'categories'], category_delete: [20, 'categories'],
  request_create: [5, 'requests'], request_review: [60, 'request_review'], profile_update: [10, 'profile'], page_update: [20, 'pages'],
  role_create: [20, 'roles'], role_update: [40, 'roles'], role_delete: [20, 'roles'], role_move: [60, 'roles']
};

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const action = url.searchParams.get('action');
    try {
      if (request.method === 'GET') {
        const profile = action === 'chat' ? null : (await resolveProfile(request)).profile;
        // Downloads are for signed-in Discord accounts only.
        if (action === 'download' && !profile) throw new HttpError(401, 'Log in with Discord to download.');
        if (action === 'download' && !profile.verified) throw new HttpError(403, 'Verify your Discord account to download.');
        const [name, args] = getQuery(action, url.searchParams, profile?.id ?? null);
        if (action === 'users' && !await rpc('kubo_limit', { subject_key: profile.id, bucket_key: 'users', maximum: 40, seconds: 60 })) {
          throw new HttpError(429, 'Too many searches. Please wait a minute.');
        }
        if (action === 'download' && !await rpc('kubo_limit', { subject_key: profile.id, bucket_key: 'downloads', maximum: 30, seconds: 60 })) {
          throw new HttpError(429, 'Too many downloads. Please wait a minute.');
        }
        if (action === 'chat') args.token = sessionToken(request)?.hash ?? null;
        const data = await rpc(name, args);
        // Files kept in R2 are handed out as a link that works for a few minutes only.
        const fileKey = action === 'download' ? storedFileKey(data?.url) : null;
        if (fileKey) {
          const config = r2Config();
          if (!config) throw new HttpError(503, 'Downloads are unavailable right now. Please try again later.');
          const name = fileKey.split('/').pop();
          return json({ url: presign(config, 'GET', fileKey, { expires: 600,
            query: { 'response-content-disposition': `attachment; filename="${name}"` } }) });
        }
        if (action === 'catalog' && data?.projects) return json(withPaths(data));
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
      if (request.method === 'POST' && action === 'image_upload') {
        requireCsrf(request, sessionToken(request));
        const { profile } = await resolveProfile(request);
        if (!profile) throw new HttpError(401, 'Your session expired. Sign in again.');
        if (!await rpc('kubo_can', { actor: profile.id, permission: 'projects' })) throw new HttpError(403, 'Your role does not allow uploading photos.');
        if (!await rpc('kubo_limit', { subject_key: profile.id, bucket_key: 'uploads', maximum: 20, seconds: 60 })) {
          throw new HttpError(429, 'Too many uploads. Please wait a minute.');
        }
        const image = await readImage(request);
        const name = new Date().toISOString().slice(0, 7) + '/' + randomBytes(16).toString('hex') + '.' + image.extension;
        const config = r2Config();
        if (!config) return json({ url: await uploadImage(name, image.type, image.bytes) });
        try {
          try {
            const webp = await makeThumb(image.bytes);
            await putObject(config, thumbKeyFor('images/' + name), 'image/webp', webp);
          } catch (error) {
            console.error(error.message);
          }
          await putObject(config, 'images/' + name, image.type, image.bytes);
        } catch (error) {
          console.error(error.message);
          throw new HttpError(503, 'Could not upload the photo. Please try again.');
        }
        return json({ url: (appOrigin() || url.origin) + '/media/images/' + name });
      }
      // A download file goes from the browser straight to R2: this only hands out the upload link.
      if (request.method === 'POST' && action === 'file_upload') {
        requireCsrf(request, sessionToken(request));
        const body = await parseBody(request);
        const { profile } = await resolveProfile(request);
        if (!profile) throw new HttpError(401, 'Your session expired. Sign in again.');
        if (!await rpc('kubo_can', { actor: profile.id, permission: 'projects' })) throw new HttpError(403, 'Your role does not allow uploading files.');
        if (!await rpc('kubo_limit', { subject_key: profile.id, bucket_key: 'uploads', maximum: 20, seconds: 60 })) {
          throw new HttpError(429, 'Too many uploads. Please wait a minute.');
        }
        const size = body?.size;
        if (!Number.isInteger(size) || size < 1) invalid('file size');
        if (size > MAX_FILE_SIZE) throw new HttpError(413, 'Files must be 5 GB or smaller.');
        if (typeof body.name !== 'string' || !body.name.trim() || body.name.length > 255) invalid('file name');
        const config = r2Config();
        if (!config) throw new HttpError(503, 'File uploads are not set up yet.');
        const key = 'files/' + new Date().toISOString().slice(0, 7) + '/' + randomBytes(8).toString('hex') + '/' + safeFileName(body.name);
        return json({ uploadUrl: presign(config, 'PUT', key, { expires: 3600 }),
          url: (appOrigin() || url.origin) + '/r2/' + key, size });
      }
      if (request.method === 'POST') {
        requireCsrf(request, sessionToken(request));
        const args = writeQuery(action, await parseBody(request));
        const { profile } = await resolveProfile(request);
        if (!profile) throw new HttpError(401, 'Your session expired. Sign in again.');
        if (verifiedActions.has(action) && !profile.verified) {
          throw new HttpError(403, 'Verify your Discord account to ' + (action === 'vote' ? 'like or dislike.' : action === 'message_create' ? 'chat.' : 'comment.'));
        }
        const [maximum, bucket_key] = limits[action] ?? [25, 'actions'];
        if (!await rpc('kubo_limit', { subject_key: profile.id, bucket_key, maximum, seconds: 60 })) {
          throw new HttpError(429, 'Too many actions. Please wait a minute.');
        }
        if (action === 'profile_update') return json(await rpc('kubo_profile_write', { actor: profile.id, args }));
        if (action === 'page_update') return json(await rpc('kubo_page_write', { actor: profile.id, args }));
        const writer = projectActions.has(action) ? 'kubo_project_write' : roleActions.has(action) ? 'kubo_role_write'
          : requestActions.has(action) ? 'kubo_request_write' : 'kubo_write';
        const result = await rpc(writer, { actor: profile.id, operation: action, args });
        if (action === 'project_create' && result?.id) {
          try { await announceProject(result.id, appOrigin() || url.origin); }
          catch (error) { console.error('Project announcement failed', error.message); }
        }
        return json(result);
      }
      return json({ error: 'Method not allowed.' }, 405, { Allow: 'GET, POST' });
    } catch (error) {
      return errorResponse(error);
    }
  }
};
