import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import media from '../api/media.mjs';
import sharp from 'sharp';
import { presign, safeFileName, storedFileKey } from '../server/r2.mjs';
import { setup } from './fixture.mjs';

const R2 = { R2_ACCOUNT_ID:'0123456789abcdef0123456789abcdef', R2_ACCESS_KEY_ID:'fixture-key-id',
  R2_SECRET_ACCESS_KEY:'fixture-secret', R2_BUCKET:'kubo-archive' };
const R2_HOST = R2.R2_ACCOUNT_ID + '.r2.cloudflarestorage.com';

test('R2: photo uploads, direct file uploads, short-lived downloads and photo redirects', async t => {
  const app = await setup();
  const objects = [];
  const store = new Map();
  const fixtureFetch = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    const target = new URL(url);
    if (target.hostname !== R2_HOST) return fixtureFetch(url, options);
    assert.equal(target.searchParams.get('X-Amz-Algorithm'), 'AWS4-HMAC-SHA256');
    const method = options.method || 'GET';
    if (method === 'PUT') {
      store.set(target.pathname, { type: options.headers['Content-Type'], body: Buffer.from(options.body) });
      objects.push({ method, path: target.pathname, type: options.headers['Content-Type'], size: options.body.length });
      return new Response(null, { status: 200 });
    }
    const hit = store.get(target.pathname);
    if (!hit) return new Response('missing', { status: 404 });
    return new Response(hit.body, { status: 200, headers: { 'content-type': hit.type || 'application/octet-stream' } });
  };
  t.after(async () => {
    for (const key of Object.keys(R2)) delete process.env[key];
    await app.close();
  });
  const reply = async (pending, status = 200) => {
    const response = await pending;
    const body = await response.json();
    assert.equal(response.status, status, JSON.stringify(body));
    return body;
  };
  const owner = await app.signIn('alice');
  const member = await app.signIn('bob');
  await app.db.query("update public.profiles set role='owner' where id=$1", [owner.profile.id]);
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

  await t.test('without R2 settings photos still go to Supabase and file uploads say so', async () => {
    const photo = await reply(app.raw('image_upload', png, 'image/png', owner));
    assert.match(photo.url, /^https:\/\/supabase\.example\//);
    await reply(app.write('file_upload', { name:'Mod.jar', size:10 }, owner), 503);
  });

  Object.assign(process.env, R2);

  await t.test('photos are stored in R2 and served through /media', async () => {
    const photo = await reply(app.raw('image_upload', png, 'image/png', owner));
    assert.match(photo.url, /^https:\/\/[a-z.:0-9]+\/media\/images\/\d{4}-\d{2}\/[0-9a-f]{32}\.png$/);
    assert.equal(objects.at(-1).method, 'PUT');
    assert.equal(objects.at(-1).type, 'image/png');
    assert.equal(objects.at(-1).path, '/kubo-archive/' + new URL(photo.url).pathname.slice('/media/'.length));
    const key = new URL(photo.url).pathname.slice('/media/'.length);
    const redirect = await media.fetch(new Request('https://kubo.example/api/media?key=' + key));
    assert.equal(redirect.status, 302);
    assert.equal(new URL(redirect.headers.get('location')).host, R2_HOST);
    assert.match(redirect.headers.get('cache-control'), /s-maxage=3600/);
    assert.equal((await media.fetch(new Request('https://kubo.example/api/media?key=files/../secret'))).status, 404);
  });

  await t.test('card photos use a small cached preview and keep the original', async () => {
    const png = await sharp({ create: { width: 64, height: 40, channels: 3, background: '#336699' } }).png().toBuffer();
    const photo = await reply(app.raw('image_upload', png, 'image/png', owner));
    const key = 't' + new URL(photo.url).pathname.slice('/media'.length);
    const preview = await media.fetch(new Request('https://kubo.example/api/media?key=' + encodeURIComponent(key)));
    assert.equal(preview.status, 200);
    assert.equal(preview.headers.get('content-type'), 'image/webp');
    assert.match(preview.headers.get('cache-control'), /immutable/);
    const bytes = Buffer.from(await preview.arrayBuffer());
    assert.equal(bytes.subarray(0, 4).toString(), 'RIFF');
    assert.ok(bytes.length < png.length || bytes.length < 8000);
    const again = await media.fetch(new Request('https://kubo.example/api/media?key=' + encodeURIComponent(key)));
    assert.equal(again.headers.get('content-type'), 'image/webp');
    const full = await media.fetch(new Request('https://kubo.example/api/media?key=' + new URL(photo.url).pathname.slice('/media/'.length)));
    assert.equal(full.status, 302);
  });

  let ticket;
  await t.test('only project managers get an upload link, with size and name checks', async () => {
    await reply(app.write('file_upload', { name:'Mod.jar', size:10 }, member), 403);
    await reply(app.write('file_upload', { name:'Mod.jar', size:0 }, owner), 400);
    await reply(app.write('file_upload', { name:'Huge.iso', size:5 * 1024 ** 3 + 1 }, owner), 413);
    await reply(app.write('file_upload', { name:'', size:10 }, owner), 400);
    ticket = await reply(app.write('file_upload', { name:'My Mod (1.2).jar', size:2048 }, owner));
    const upload = new URL(ticket.uploadUrl);
    assert.equal(upload.host, R2_HOST);
    assert.equal(upload.searchParams.get('X-Amz-Expires'), '3600');
    assert.match(ticket.url, /^https:\/\/[a-z.:0-9]+\/r2\/files\/\d{4}-\d{2}\/[0-9a-f]{16}\/My_Mod_1\.2_\.jar$/);
    assert.equal(decodeURIComponent(upload.pathname), '/kubo-archive/' + storedFileKey(ticket.url));
    assert.equal(ticket.size, 2048);
  });

  await t.test('an uploaded file is downloaded through a ten-minute link for verified members', async () => {
    const made = await reply(app.write('project_create', { requestId:randomUUID(), title:'Mod', category:'tools', summary:'s', text:'t',
      links:[{ label:'Jar', url:ticket.url, size:2048 }, { label:'Mirror', url:'https://example.org/mod.jar' }], images:[] }, owner));
    const stored = await reply(app.get('download', { id:made.id, link:0 }, owner));
    const link = new URL(stored.url);
    assert.equal(link.host, R2_HOST);
    assert.equal(link.searchParams.get('X-Amz-Expires'), '600');
    assert.equal(link.searchParams.get('response-content-disposition'), 'attachment; filename="My_Mod_1.2_.jar"');
    assert.equal((await reply(app.get('download', { id:made.id, link:1 }, owner))).url, 'https://example.org/mod.jar');
    await reply(app.get('download', { id:made.id, link:0 }), 401);
    const projects = (await reply(app.get('catalog'))).projects;
    assert.equal(projects.find(p => p.id === made.id).downloads, 2);
  });

  await t.test('helpers', () => {
    assert.equal(safeFileName('../../etc/passwd'), 'etc_passwd');
    assert.equal(safeFileName('Привет.zip'), 'zip');
    assert.equal(safeFileName('Kubo Client v2.0.zip'), 'Kubo_Client_v2.0.zip');
    assert.equal(storedFileKey('https://www.kuboarchive.xyz/r2/files/2026-12/0123456789abcdef/a.jar'), 'files/2026-12/0123456789abcdef/a.jar');
    assert.equal(storedFileKey('https://www.kuboarchive.xyz/r2/images/x.png'), null);
    assert.equal(storedFileKey('https://example.org/file.zip'), null);
    const url = new URL(presign({ keyId:'k', secret:'s', bucket:'b', host:'h.example' }, 'GET', 'a b/c', { expires:999999 }));
    assert.equal(url.pathname, '/b/a%20b/c');
    assert.equal(url.searchParams.get('X-Amz-Expires'), '604800');
  });
});
