import { createServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { PGlite } from '@electric-sql/pglite';
import auth from '../api/auth.mjs';
import community from '../api/community.mjs';
import { newSession, signingKey } from '../server/http.mjs';

const root = new URL('../', import.meta.url);
const config = JSON.parse(await readFile(new URL('vercel.json', root)));
export const migration = await readFile(new URL('supabase/kubo-archive.sql', root), 'utf8') + '\n' +
  await readFile(new URL('supabase/002-projects.sql', root), 'utf8') + '\n' +
  await readFile(new URL('supabase/003-project-media.sql', root), 'utf8') + '\n' +
  await readFile(new URL('supabase/004-users.sql', root), 'utf8') + '\n' +
  await readFile(new URL('supabase/005-roles.sql', root), 'utf8') + '\n' +
  await readFile(new URL('supabase/006-redesign.sql', root), 'utf8') + '\n' +
  await readFile(new URL('supabase/007-pages.sql', root), 'utf8') + '\n' +
  await readFile(new URL('supabase/008-restore.sql', root), 'utf8') + '\n' +
  await readFile(new URL('supabase/009-verified.sql', root), 'utf8') + '\n' +
  await readFile(new URL('supabase/010-verify-page.sql', root), 'utf8') + '\n' +
  await readFile(new URL('supabase/011-pings.sql', root), 'utf8');

export const discordAccounts = {
  alice: { id:'100000000000000001', username:'alice', global_name:'Alice',
    avatar:'12345678123456781234567812345678', discriminator:'0' },
  bob: { id:'100000000000000002', username:'bob', global_name:'Bob', avatar:null, discriminator:'0' },
  cara: { id:'100000000000000003', username:'cara', global_name:'Cara', avatar:null, discriminator:'0161' },
  dan: { id:'100000000000000004', username:'dan', global_name:'Dan', avatar:null, discriminator:'0' }
};

export async function setup() {
  const db = new PGlite();
  const nativeFetch = globalThis.fetch;
  let origin = 'https://kubo.example';
  let weakNetwork = false;
  const authorizations = {};
  const uploads = [];
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls; grant usage on schema public to service_role');
  await db.exec(migration);
  Object.assign(process.env, { DISCORD_CLIENT_ID:'999999999999999999', DISCORD_CLIENT_SECRET:'fixture-oauth-value',
    DISCORD_REDIRECT_URI:origin + '/api/auth/callback', SESSION_SECRET:'01'.repeat(32),
    SUPABASE_URL:'https://supabase.example', SUPABASE_SERVICE_ROLE_KEY:'fixture-service-role-value' });
  const query = async (name, args) => {
    if (!/^kubo_[a-z_]+$/.test(name) || Object.keys(args).some(key => !/^[a-z_]+$/.test(key))) throw new Error('Invalid RPC fixture');
    const params = Object.keys(args).map((key, i) => `"${key}"=>$${i + 1}`);
    const { rows } = await db.query(`select public.${name}(${params.join(',')}) as data`,Object.values(args));
    return rows[0].data;
  };
  globalThis.fetch = async (url, options) => {
    const target = new URL(url);
    if (target.hostname === 'supabase.example') {
      if (weakNetwork) return Response.json({ code:'PGRST001' },{ status:503 });
      if (options.headers.apikey !== process.env.SUPABASE_SERVICE_ROLE_KEY) return Response.json({}, { status:401 });
      if (target.pathname.startsWith('/storage/v1/object/upload/sign/project-files/')) {
        return Response.json({ url:target.pathname.slice('/storage/v1'.length) + '?token=fixture' });
      }
      if (target.pathname.startsWith('/storage/v1/object/project-images/')) {
        uploads.push({ path:target.pathname, type:options.headers['Content-Type'], size:options.body.length });
        return Response.json({ Key:target.pathname });
      }
      try {
        return Response.json(await query(target.pathname.split('/').at(-1), JSON.parse(options.body)));
      } catch (error) {
        const status = /^PT\d{3}$/.test(error.code || '') ? +error.code.slice(2) : error.code === '23505' ? 409 : 400;
        if (!/^PT\d{3}$/.test(error.code || '') && !['23505','23514','23503','22P02'].includes(error.code)) {
          console.error('PostgreSQL fixture error', error.message, error.where);
        }
        return Response.json({ code:error.code, message:error.message },{ status });
      }
    }
    if (target.hostname === 'discord.com' && target.pathname.endsWith('/oauth2/token')) {
      const form = options.body;
      const name = form.get('code');
      const actualChallenge = (await import('node:crypto')).createHash('sha256').update(form.get('code_verifier')).digest('base64url');
      if (!authorizations[name] || actualChallenge !== authorizations[name] ||
          form.get('redirect_uri') !== process.env.DISCORD_REDIRECT_URI ||
          form.get('client_secret') !== process.env.DISCORD_CLIENT_SECRET) return Response.json({}, { status:400 });
      return Response.json({ access_token:'discord-fixture:' + name, refresh_token:'refresh-fixture:' + name,
        expires_in:604800, scope: name.startsWith('unverified') ? 'identify' : 'identify guilds.join' });
    }
    if (target.hostname === 'discord.com' && target.pathname.endsWith('/users/@me')) {
      const name = options.headers.Authorization.split(':').at(-1);
      return Response.json(discordAccounts[name]);
    }
    return nativeFetch(url,options);
  };

  const get = (action, params = {}, credentials = {}, extra = {}) => {
    const url = new URL('/api/community',origin);
    url.search = new URLSearchParams({ action, ...params });
    return community.fetch(new Request(url, { headers:{ cookie:credentials.cookie || '', ...extra } }));
  };
  const write = (action, data, credentials, extra = {}) => community.fetch(new Request(origin + '/api/community?action=' + action, {
    method:'POST', headers:{ origin, 'content-type':'application/json', cookie:credentials.cookie, 'x-kubo-csrf':credentials.csrf,...extra },
    body:JSON.stringify(data)
  }));
  const raw = (action, body, type, credentials) => community.fetch(new Request(origin + '/api/community?action=' + action, {
    method:'POST', headers:{ origin, 'content-type':type, cookie:credentials.cookie, 'x-kubo-csrf':credentials.csrf }, body
  }));

  async function signIn(name, wrongState = false) {
    const first = await auth.fetch(new Request(origin + '/api/auth?action=login&returnTo=%23%2Fchat'));
    const authorize = new URL(first.headers.get('location'));
    authorizations[name] = authorize.searchParams.get('code_challenge');
    const state = wrongState ? 'changed' : authorize.searchParams.get('state');
    const callback = await auth.fetch(new Request(origin + '/api/auth/callback?code=' + name + '&state=' + state, {
      headers:{ cookie:first.headers.getSetCookie()[0].split(';')[0] }
    }));
    const cookie = callback.headers.getSetCookie().find(value => value.startsWith('__Host-kubo-session='))?.split(';')[0] || '';
    const session = await auth.fetch(new Request(origin + '/api/auth?action=session', { headers:{ cookie } }));
    return { first, authorize, callback, cookie, ...await session.json() };
  }

  async function directSession(profile, expiresInPast = false) {
    const session = newSession(signingKey());
    const expiry = expiresInPast ? new Date(Date.now()-10000) : session.expires;
    await db.query('insert into public.kubo_sessions values ($1,$2,$3)',[session.hash,profile,expiry]);
    return session.cookie.split(';')[0];
  }

  let https;
  let certFiles;
  async function listen() {
    const types = { '.html':'text/html', '.css':'text/css', '.js':'application/javascript', '.png':'image/png', '.svg':'image/svg+xml' };
    certFiles = await mkdtemp(path.join(tmpdir(),'kubo-https-'));
    const key = path.join(certFiles,'key.pem');
    const cert = path.join(certFiles,'cert.pem');
    execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-sha256','-days','1',
      '-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost'],{ stdio:'ignore' });
    https = createServer({ key:await readFile(key), cert:await readFile(cert) },async (incoming, outgoing) => {
      try {
        const url = new URL(incoming.url,origin);
        let response;
        const handler = url.pathname === '/api/community' ? community
          : ['/api/auth','/api/auth/callback'].includes(url.pathname) ? auth : null;
        if (handler) {
          const init = { method:incoming.method, headers:incoming.headers };
          if (!['GET','HEAD'].includes(incoming.method)) Object.assign(init, { body:Readable.toWeb(incoming), duplex:'half' });
          response = await handler.fetch(new Request(url,init));
        } else {
          const file = url.pathname === '/' ? '/index.html' : url.pathname === '/verify' ? '/verify.html' : url.pathname;
          if (!/^\/[a-zA-Z0-9-]+\.[a-z]+$/.test(file)) throw new Error('Unknown asset');
          response = new Response(await readFile(new URL('public' + file,root)), { headers:{
            'Content-Type':types[path.extname(file)] || 'application/octet-stream',
            ...Object.fromEntries(config.headers[0].headers.map(({key,value}) => [key,value]))
          } });
        }
        for (const [name,value] of response.headers) if (name !== 'set-cookie') outgoing.setHeader(name,value);
        if (response.headers.has('set-cookie')) outgoing.setHeader('Set-Cookie',response.headers.getSetCookie());
        outgoing.writeHead(response.status);
        if (response.body) Readable.fromWeb(response.body).pipe(outgoing);
        else outgoing.end();
      } catch (error) {
        outgoing.writeHead(404);
        outgoing.end('Not available');
      }
    });
    await new Promise(resolve => https.listen(0,resolve));
    origin = 'https://localhost:' + https.address().port;
    process.env.DISCORD_REDIRECT_URI = origin + '/api/auth/callback';
    return origin;
  }

  return {
    db, query, get, write, raw, signIn, directSession, listen, authorizations, uploads,
    get origin() { return origin; },
    set slowDb(value) { weakNetwork = value; },
    async close() {
      globalThis.fetch = nativeFetch;
      if (https) await new Promise(resolve => {
        https.close(resolve);
        https.closeAllConnections();
      });
      if (certFiles) await rm(certFiles,{recursive:true,force:true});
      await db.close();
    }
  };
}
