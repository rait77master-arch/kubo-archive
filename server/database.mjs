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

// One-time upload URL for the public project-files bucket; the browser sends the file itself.
export async function signedFileUpload(path, fileName) {
  const { url, auth } = supabase();
  let response;
  try {
    response = await fetch(new URL('/storage/v1/object/upload/sign/project-files/' + path, url), {
      method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: '{}',
      signal: AbortSignal.timeout(8000), redirect: 'error'
    });
  } catch {
    throw new HttpError(503, 'Could not prepare the upload. Please try again.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || typeof data?.url !== 'string' || !data.url.startsWith('/object/upload/sign/')) {
    console.error('Supabase signed upload failed', response.status);
    throw new HttpError(503, 'Could not prepare the upload. Please try again.');
  }
  const publicUrl = new URL('/storage/v1/object/public/project-files/' + path, url);
  publicUrl.searchParams.set('download', fileName);
  return { uploadUrl: new URL('/storage/v1' + data.url, url).href, url: publicUrl.href };
}

export async function rpc(name, args) {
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
  if (['23503','23514','22P02'].includes(issue.code)) throw new HttpError(400, 'This request contains invalid or unavailable data.');
  console.error('Supabase RPC failed', name, response.status, issue.code);
  throw new HttpError(503, 'Online services are temporarily unavailable. Please try again.');
}

export async function resolveProfile(request) {
  const token = sessionToken(request);
  const profile = token ? await rpc('kubo_session', { token: token.hash }) : null;
  return { token, profile };
}
