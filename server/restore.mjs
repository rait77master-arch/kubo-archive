// Shared by /api/verify and /api/auth: encrypted Discord tokens for member restore.
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { rpc } from './database.mjs';

const API = 'https://discord.com/api/v10';
export const SNOWFLAKE = /^\d{17,22}$/;

// Bot token, Kubo server and verified role, plus the token encryption key derived from SESSION_SECRET.
export function restoreSettings(signingKey) {
  const guildId = process.env.VERIFY_GUILD_ID || (process.env.DISCORD_GUILD_IDS || '').split(/[\s,]+/).find(Boolean);
  return {
    botToken: process.env.DISCORD_BOT_TOKEN || null,
    guildId: SNOWFLAKE.test(guildId || '') ? guildId : null,
    roleId: SNOWFLAKE.test(process.env.VERIFY_ROLE_ID || '') ? process.env.VERIFY_ROLE_ID : null,
    secret: createHmac('sha256', signingKey).update('kubo-restore-v1').digest()
  };
}

// Save a member who granted guilds.join, add them to the Kubo server and give the verified role.
// Returns 'ok' (saved and added), 'saved' (saved, could not add) or 'scope' (no guilds.join).
export async function verifyMember(token, user, config) {
  if (!String(token.scope || '').split(' ').includes('guilds.join') || !token.refresh_token) return 'scope';
  await rpc('kubo_restore_save', { args: sealRecord(tokenRecord(token, user), config.secret) });
  if (!config.botToken || !config.guildId) return 'ok';
  const joined = await addToGuild(config, config.guildId, user.id, token.access_token, config.roleId ? [config.roleId] : []);
  if ([201, 204].includes(joined.status)) return 'ok';
  console.error('Verify: could not add member to the server', joined.status, joined.data?.code);
  return 'saved';
}

// Check if user is currently a member of the guild.
export async function isMember(config, userId) {
  if (!config.botToken || !config.guildId) return false;
  const res = await discord(`/guilds/${config.guildId}/members/${userId}`, { token: 'Bot ' + config.botToken });
  return res.status === 200;
}

// ---------- token encryption (AES-256-GCM) ----------
export function seal(text, secret) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', secret, iv);
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
}

export function open(sealed, secret) {
  const [version, iv, tag, data] = String(sealed).split('.');
  if (version !== 'v1') throw new Error('Unknown token format.');
  const decipher = createDecipheriv('aes-256-gcm', secret, Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
}

// ---------- Discord calls ----------
export async function discord(path, { method = 'GET', token, body, form } = {}) {
  const headers = { 'User-Agent': 'KuboArchive (https://www.kuboarchive.xyz, 1.0)' };
  if (token) headers.Authorization = token;
  let payload;
  if (form) payload = new URLSearchParams(form);
  else if (body) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const response = await fetch(API + path, { method, headers, body: payload, redirect: 'error', signal: AbortSignal.timeout(8000) });
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  return { status: response.status, data };
}

export function tokenRecord(token, user) {
  return {
    discord_id: user.id,
    username: user.username || 'unknown',
    refresh_token: token.refresh_token,
    access_token: token.access_token,
    access_expires: new Date(Date.now() + (Number(token.expires_in) || 604800) * 1000).toISOString()
  };
}

export function sealRecord(record, secret) {
  return { ...record, refresh_token: seal(record.refresh_token, secret), access_token: seal(record.access_token, secret) };
}

export async function addToGuild(config, guildId, userId, accessToken, roles) {
  const added = await discord(`/guilds/${guildId}/members/${userId}`, {
    method: 'PUT', token: 'Bot ' + config.botToken, body: { access_token: accessToken, ...(roles.length ? { roles } : {}) }
  });
  if (added.status === 204) {  // already a member: Discord ignores `roles`, so add them one by one
    for (const role of roles) {
      await discord(`/guilds/${guildId}/members/${userId}/roles/${role}`, { method: 'PUT', token: 'Bot ' + config.botToken });
    }
  }
  return added;
}
