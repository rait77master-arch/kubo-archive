import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { migration } from './fixture.mjs';
import verify, { seal, open } from '../api/verify.mjs';

test('restore: token encryption round-trips and rejects tampering', () => {
  const key = randomBytes(32);
  const sealed = seal('refresh-token-123', key);
  assert.match(sealed, /^v1\./);
  assert.equal(open(sealed, key), 'refresh-token-123');
  assert.throws(() => open(sealed.slice(0, -2) + 'AA', key));
  assert.throws(() => open(sealed, randomBytes(32)));
});

test('restore: SQL save, page, stats and forget; browsers have no access', async () => {
  const db = new PGlite();
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls; grant usage on schema public to service_role');
  await db.exec(migration);
  const save = id => db.query('select public.kubo_restore_save($1::jsonb) ok', [JSON.stringify({
    discord_id: id, username: 'user' + id.slice(-2), refresh_token: 'r', access_token: 'a',
    access_expires: new Date(Date.now() + 3600e3).toISOString() })]);
  for (const id of ['100000000000000009', '100000000000000010', '99999999999999999']) assert.equal((await save(id)).rows[0].ok, true);
  await save('100000000000000010');  // saving twice updates, not duplicates
  const page = async (after, n) => (await db.query('select discord_id from public.kubo_restore_page($1,$2)', [after, n])).rows.map(r => r.discord_id);
  assert.deepEqual(await page(null, 2), ['99999999999999999', '100000000000000009']);
  assert.deepEqual(await page('100000000000000009', 10), ['100000000000000010']);
  assert.equal((await db.query('select public.kubo_restore_stats() s')).rows[0].s.total, 3);
  assert.equal((await db.query("select public.kubo_restore_forget('100000000000000010') f")).rows[0].f, true);
  assert.equal((await db.query("select public.kubo_restore_forget('100000000000000010') f")).rows[0].f, false);
  await db.exec('set role anon');
  await assert.rejects(db.query('select * from public.kubo_restore_members'), { code: '42501' });
  await assert.rejects(db.query('select public.kubo_restore_stats()'), { code: '42501' });
  await db.exec('reset role');
  await db.close();
});

test('restore: bot API refuses callers without the bot token', async () => {
  Object.assign(process.env, {
    DISCORD_CLIENT_ID: '123456789012345678', DISCORD_CLIENT_SECRET: 'secret',
    DISCORD_REDIRECT_URI: 'https://www.kuboarchive.xyz/api/auth/callback',
    SESSION_SECRET: 'a'.repeat(64), DISCORD_BOT_TOKEN: 'bot-token'
  });
  const call = auth => verify.fetch(new Request('https://www.kuboarchive.xyz/api/verify', {
    method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json' }, body: '{"action":"stats"}' }));
  assert.equal((await call('Bot wrong')).status, 401);
  assert.equal((await call('')).status, 401);
  const start = await verify.fetch(new Request('https://www.kuboarchive.xyz/api/verify?action=start'));
  assert.equal(start.status, 303);
  const location = new URL(start.headers.get('location'));
  assert.equal(location.searchParams.get('scope'), 'identify guilds.join');
  assert.equal(location.searchParams.get('redirect_uri'), 'https://www.kuboarchive.xyz/api/verify/callback');
  const forged = await verify.fetch(new Request('https://www.kuboarchive.xyz/api/verify/callback?state=x&code=y'));
  assert.equal(forged.headers.get('location'), '/verify/?result=invalid');
});
