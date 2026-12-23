import { neon } from '@neondatabase/serverless';
import { HttpError, sessionToken } from './http.mjs';

function supabase() {
  const raw = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  let url;
  try {
    url = new URL(raw);
    if (url.protocol !== 'https:' || url.origin !== raw.replace(/\/$/, '') || !key) throw new Error();
  } catch {
    throw new HttpError(503, 'Online services are unavailable. Please try again later.');
  }
  return { url, key, auth: { apikey: key, ...(key.startsWith('sb_secret_') ? {} : { Authorization: 'Bearer ' + key }) } };
}

export async function uploadImage(name, type, bytes) {
  const { url, auth } = supabase();
  let response;
  try {
    response = await fetch(new URL('/storage/v1/object/project-images/' + name, url), {
      method: 'POST', headers: { ...auth, 'Content-Type': type, 'Cache-Control': 'max-age=31536000', 'x-upsert': 'false' },
      body: bytes, signal: AbortSignal.timeout(15000), redirect: 'error'
    });
  } catch {
    throw new HttpError(503, 'Could not upload the photo. Please try again.');
  }
  if (!response.ok) {
    console.error('Supabase storage upload failed', response.status);
    throw new HttpError(503, 'Could not upload the photo. Please try again.');
  }
  return new URL('/storage/v1/object/public/project-images/' + name, url).href;
}

// Names and types are fixed. Callers cannot choose a function or a cast.
const CALLS = {
  kubo_can: [['actor', 'uuid'], ['permission', 'text']],
  kubo_catalog: [['actor', 'uuid']],
  kubo_category_list: [],
  kubo_chat: [['actor', 'uuid'], ['before_id', 'integer'], ['after_id', 'integer'], ['known', 'integer[]']],
  kubo_chat_online: [['token', 'text'], ['before_id', 'integer'], ['after_id', 'integer'], ['known', 'integer[]']],
  kubo_comments: [['actor', 'uuid'], ['post', 'integer'], ['sort', 'text'], ['anchor', 'integer'], ['skip_count', 'integer'], ['focus_id', 'integer']],
  kubo_content: [['content_key', 'text']],
  kubo_content_write: [['actor', 'uuid'], ['content_key', 'text'], ['content', 'jsonb']],
  kubo_find_profile: [['person', 'uuid']],
  kubo_is_owner: [['actor', 'uuid']],
  kubo_is_verified: [['person', 'uuid']],
  kubo_limit: [['subject_key', 'text'], ['bucket_key', 'text'], ['maximum', 'integer'], ['seconds', 'integer']],
  kubo_members: [['term', 'text'], ['before_joined', 'timestamptz'], ['before_id', 'uuid']],
  kubo_moderation: [['actor', 'uuid'], ['before_report', 'integer'], ['before_log', 'integer'], ['include_reports', 'boolean'], ['include_logs', 'boolean']],
  kubo_notifications: [['actor', 'uuid'], ['before_id', 'integer'], ['count_only', 'boolean']],
  kubo_organizations: [['actor', 'uuid'], ['org', 'uuid'], ['after_org', 'uuid'], ['after_member', 'uuid']],
  kubo_page: [['page_key', 'text']],
  kubo_page_write: [['actor', 'uuid'], ['args', 'jsonb']],
  kubo_people: [['term', 'text']],
  kubo_profile_write: [['actor', 'uuid'], ['args', 'jsonb']],
  kubo_project_download: [['project', 'integer'], ['link', 'integer']],
  kubo_project_write: [['actor', 'uuid'], ['operation', 'text'], ['args', 'jsonb']],
  kubo_publications: [['actor', 'uuid'], ['target', 'integer'], ['org', 'uuid'], ['before_id', 'integer']],
  kubo_rating: [['kind', 'text'], ['target', 'integer'], ['actor', 'uuid'], ['ups', 'integer'], ['downs', 'integer']],
  kubo_request_write: [['actor', 'uuid'], ['operation', 'text'], ['args', 'jsonb']],
  kubo_requests: [['actor', 'uuid'], ['status_filter', 'text'], ['before_id', 'integer']],
  kubo_restore_forget: [['member', 'text']],
  kubo_restore_page: [['after_id', 'text'], ['page_size', 'integer']],
  kubo_restore_save: [['args', 'jsonb']],
  kubo_restore_stats: [],
  kubo_role_write: [['actor', 'uuid'], ['operation', 'text'], ['args', 'jsonb']],
  kubo_roles: [['actor', 'uuid']],
  kubo_session: [['token', 'text'], ['revoke', 'boolean']],
  kubo_signin: [['account', 'jsonb'], ['token', 'text'], ['expires', 'timestamptz']],
  kubo_users: [['actor', 'uuid'], ['term', 'text'], ['before_joined', 'timestamptz'], ['before_id', 'uuid']],
  kubo_vote: [['actor', 'uuid'], ['kind', 'text'], ['target', 'integer'], ['expected', 'smallint'], ['desired', 'smallint']],
  kubo_write: [['actor', 'uuid'], ['operation', 'text'], ['args', 'jsonb']]
};

let neonSql;
function neonDb() {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  neonSql ??= neon(url);
  return neonSql;
}

function databaseError(error, name) {
  const code = String(error?.code || '');
  const message = String(error?.message || '');
  if (/^PT(?:400|401|403|404|409|429)$/.test(code)) {
    const clean = message.replace(/\s+/g, ' ').trim().slice(0, 180);
    throw new HttpError(Number(code.slice(2)), clean || 'This request was rejected.');
  }
  if (code === '23505') throw new HttpError(409, 'That name or record is already in use.');
  if (['23503', '23514', '22P02'].includes(code)) throw new HttpError(400, 'This request contains invalid or unavailable data.');
  console.error('Database RPC failed', name, code);
  throw new HttpError(503, 'Online services are temporarily unavailable. Please try again.');
}

async function neonRpc(name, args) {
  const spec = CALLS[name];
  if (!spec) throw new HttpError(400, 'This request contains invalid or unavailable data.');
  const known = new Map(spec);
  for (const key of Object.keys(args)) {
    if (!known.has(key)) throw new HttpError(400, 'This request contains invalid or unavailable data.');
  }
  const used = spec.filter(([key]) => args[key] !== undefined);
  const values = used.map(([key]) => args[key]);
  const list = used.map(([key, type], index) => key + ' => $' + (index + 1) + '::' + type).join(', ');
  // SETOF comes back as one JSON object per row, the same shape PostgREST returned.
  const query = name === 'kubo_restore_page'
    ? 'select to_jsonb(t) as result from ' + name + '(' + list + ') t'
    : 'select ' + name + '(' + list + ') as result';
  try {
    const rows = await neonDb().query(query, values);
    if (name === 'kubo_restore_page') return rows.map(row => row.result);
    return rows[0]?.result ?? null;
  } catch (error) {
    databaseError(error, name);
  }
}

async function supabaseRpc(name, args) {
  const { url, key } = supabase();
  let response;
  try {
    response = await fetch(new URL('/rest/v1/rpc/' + name, url), {
      method: 'POST',
      headers: { apikey: key, ...(key.startsWith('sb_secret_') ? {} : { Authorization: 'Bearer ' + key }),
        'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(6500),
      redirect: 'error'
    });
  } catch {
    throw new HttpError(503, 'Could not connect to online services. Please try again.');
  }
  if (response.ok) return response.json();
  const issue = await response.json().catch(() => ({}));
  if (/^PT(?:400|401|403|404|409|429)$/.test(issue.code || '')) throw new HttpError(Number(issue.code.slice(2)), issue.message);
  if (issue.code === '23505') throw new HttpError(409, 'That name or record is already in use.');
  if (['23503', '23514', '22P02'].includes(issue.code)) throw new HttpError(400, 'This request contains invalid or unavailable data.');
  console.error('Supabase RPC failed', name, response.status, issue.code);
  throw new HttpError(503, 'Online services are temporarily unavailable. Please try again.');
}

export async function rpc(name, args = {}) {
  if (neonDb()) return neonRpc(name, args);
  return supabaseRpc(name, args);
}

function banDetails(row) {
  const reason = typeof row.reason === 'string' ? row.reason.replace(/\s+/g, ' ').trim().slice(0, 180) : '';
  const expiresAt = typeof row.expiresAt === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(row.expiresAt) ? row.expiresAt : null;
  return { reason: reason || null, expiresAt };
}

export async function resolveProfile(request) {
  const token = sessionToken(request);
  const row = token ? await rpc('kubo_session', { token: token.hash }) : null;
  if (row?.banned === true) return { token, profile: null, banned: banDetails(row) };
  return { token, profile: row, banned: null };
}
