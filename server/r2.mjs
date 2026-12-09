// Cloudflare R2 through its S3-compatible API: pre-signed URLs (AWS Signature V4), no SDK.
// Files never pass through Vercel: browsers upload to and download from R2 directly.
import { createHash, createHmac } from 'node:crypto';

export const MAX_FILE_SIZE = 5 * 1024 * 1024 * 1024;  // one pre-signed PUT can carry up to 5 GB

export function r2Config() {
  const { R2_ACCOUNT_ID: account, R2_ACCESS_KEY_ID: keyId, R2_SECRET_ACCESS_KEY: secret, R2_BUCKET: bucket } = process.env;
  if (!account || !keyId || !secret || !bucket) return null;
  if (!/^[0-9a-f]{32}$/.test(account) || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) return null;
  return { account, keyId, secret, bucket, host: account + '.r2.cloudflarestorage.com' };
}

const encode = value => encodeURIComponent(value).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const hmac = (key, value) => createHmac('sha256', key).update(value).digest();
const sha256 = value => createHash('sha256').update(value).digest('hex');

// Returns a URL that allows one method on one object until it expires (max 7 days).
export function presign(config, method, key, { expires = 3600, query = {}, now = new Date() } = {}) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const day = stamp.slice(0, 8);
  const scope = `${day}/auto/s3/aws4_request`;
  const path = '/' + config.bucket + '/' + key.split('/').map(encode).join('/');
  const params = {
    ...query,
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': config.keyId + '/' + scope,
    'X-Amz-Date': stamp,
    'X-Amz-Expires': String(Math.min(Math.max(1, Math.floor(expires)), 604800)),
    'X-Amz-SignedHeaders': 'host'
  };
  const canonicalQuery = Object.keys(params).sort().map(k => encode(k) + '=' + encode(params[k])).join('&');
  const request = [method, path, canonicalQuery, 'host:' + config.host + '\n', 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const toSign = ['AWS4-HMAC-SHA256', stamp, scope, sha256(request)].join('\n');
  const key4 = hmac(hmac(hmac(hmac('AWS4' + config.secret, day), 'auto'), 's3'), 'aws4_request');
  const signature = createHmac('sha256', key4).update(toSign).digest('hex');
  return `https://${config.host}${path}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

// Server-side upload of a small object (project photos).
export async function putObject(config, key, type, bytes) {
  const response = await fetch(presign(config, 'PUT', key, { expires: 300 }), {
    method: 'PUT', headers: { 'Content-Type': type, 'Cache-Control': 'public, max-age=31536000, immutable' },
    body: bytes, signal: AbortSignal.timeout(15000), redirect: 'error'
  });
  if (!response.ok) throw new Error('R2 upload failed with HTTP ' + response.status);
}

// Stored links point at the site, not at R2: /r2/files/... (downloads) and /media/images/... (photos).
export const FILE_KEY = /^files\/\d{4}-\d{2}\/[0-9a-f]{16}\/[A-Za-z0-9._-]{1,120}$/;
export const IMAGE_KEY = /^images\/\d{4}-\d{2}\/[0-9a-f]{32}\.(?:png|jpg|webp|gif)$/;

export function storedFileKey(link) {
  try {
    const url = new URL(link);
    if (!url.pathname.startsWith('/r2/')) return null;
    const key = decodeURIComponent(url.pathname.slice(4));
    return FILE_KEY.test(key) ? key : null;
  } catch {
    return null;
  }
}

export function safeFileName(name) {
  const clean = String(name).normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^[._]+/, '').replace(/_+/g, '_').slice(-120);
  return clean || 'file';
}
