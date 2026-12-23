// /api/bot — owner-only snapshot of the Kubo Discord bot: verified role, site restore list, members.
import { rpc, resolveProfile } from '../server/database.mjs';
import { HttpError, errorResponse, json, requireCsrf, sessionToken, signingKey } from '../server/http.mjs';
import { discord, restoreSettings } from '../server/restore.mjs';
import { configuration, pull } from './verify.mjs';

const SNOWFLAKE = /^\d{17,22}$/;

function botConfig() {
  const key = signingKey();
  if (key) return restoreSettings(key);
  const guildId = process.env.VERIFY_GUILD_ID || (process.env.DISCORD_GUILD_IDS || '').split(/[\s,]+/).find(Boolean);
  return {
    botToken: process.env.DISCORD_BOT_TOKEN || null,
    guildId: SNOWFLAKE.test(guildId || '') ? guildId : null,
    roleId: SNOWFLAKE.test(process.env.VERIFY_ROLE_ID || '') ? process.env.VERIFY_ROLE_ID : null
  };
}

function asCount(value) {
  if (typeof value === 'string' && /^\d+$/.test(value)) return Number(value);
  return Number.isInteger(value) ? value : null;
}

function avatarUrl(user) {
  if (!user?.id || !user.avatar) return null;
  const ext = user.avatar.startsWith('a_') ? 'gif' : 'png';
  return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${ext}?size=128`;
}

async function roleSnapshot(token, guildId, roleId) {
  let resolved = roleId;
  let roleName = null;
  const roles = await discord(`/guilds/${guildId}/roles`, { token: 'Bot ' + token });
  if (roles.status === 200 && Array.isArray(roles.data)) {
    const match = roles.data.find(role => role.id === resolved)
      || roles.data.find(role => /^verified$/i.test(role.name || ''));
    if (match) { resolved = match.id; roleName = match.name; }
  }
  let scanned = 0;
  let verified = 0;
  let after = '';
  for (let page = 0; page < 10; page++) {
    const query = '/guilds/' + guildId + '/members?limit=1000' + (after ? '&after=' + after : '');
    const batch = await discord(query, { token: 'Bot ' + token });
    if (batch.status !== 200 || !Array.isArray(batch.data)) {
      return { role: roleName, discord: scanned ? verified : null, scanned, denied: batch.status === 403 };
    }
    if (!batch.data.length) break;
    scanned += batch.data.length;
    if (resolved) verified += batch.data.filter(member => member.roles?.includes(resolved)).length;
    after = batch.data.at(-1)?.user?.id;
    if (!after || batch.data.length < 1000) break;
  }
  return { role: roleName, discord: resolved ? verified : null, scanned, denied: false };
}

function guildList(payload) {
  if (!Array.isArray(payload)) return [];
  return payload.filter(guild => guild && SNOWFLAKE.test(String(guild.id || ''))).slice(0, 200).map(guild => ({
    id: String(guild.id),
    name: typeof guild.name === 'string' ? guild.name.slice(0, 100) : 'Server'
  }));
}

async function transfer(request) {
  const session = sessionToken(request);
  requireCsrf(request, session);
  const { profile } = await resolveProfile(request);
  if (!profile) throw new HttpError(401, 'Sign in to continue.');
  if (profile.role !== 'owner') throw new HttpError(403, 'Only the site owner can transfer members.');
  if (!await rpc('kubo_limit', { subject_key: profile.id, bucket_key: 'transfer', maximum: 40, seconds: 60 })) {
    throw new HttpError(429, 'Too many transfer steps. Please wait a minute.');
  }
  let body;
  try { body = await request.json(); } catch { throw new HttpError(400, 'Invalid JSON.'); }
  const guildId = String(body.guildId || '');
  const roleId = body.roleId == null || body.roleId === '' ? '' : String(body.roleId);
  const after = body.after == null || body.after === '' ? null : String(body.after);
  if (!SNOWFLAKE.test(guildId) || (roleId && !SNOWFLAKE.test(roleId)) || (after !== null && !SNOWFLAKE.test(after))) {
    throw new HttpError(400, 'Server and role IDs must be Discord IDs.');
  }
  const config = configuration();
  if (!config?.botToken) throw new HttpError(503, 'Verification is not configured.');
  const present = await discord('/guilds/' + guildId, { token: 'Bot ' + config.botToken });
  if (present.status !== 200) {
    throw new HttpError(400, 'Invite the bot to that server first, with Create Invite and Manage Roles. The old server does not need to be online.');
  }
  return pull({ guild_id: guildId, role_ids: roleId ? [roleId] : [], after, size: 5 }, config);
}

export default {
  async fetch(request) {
    if (request.method === 'POST') {
      try { return await transfer(request); }
      catch (error) { return errorResponse(error); }
    }
    if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405, { Allow: 'GET, POST' });
    try {
      const { profile } = await resolveProfile(request);
      if (!profile) throw new HttpError(401, 'Sign in to continue.');
      if (profile.role !== 'owner') throw new HttpError(403, 'Only the site owner can view the bot.');
      if (!await rpc('kubo_limit', { subject_key: profile.id, bucket_key: 'bot', maximum: 20, seconds: 60 })) {
        throw new HttpError(429, 'Too many refreshes. Please wait a minute.');
      }

      let saved = null;
      try { saved = await rpc('kubo_restore_stats', {}); } catch { saved = null; }

      const config = botConfig();
      const result = {
        bot: null,
        online: null,
        guild: { name: null, members: null, online: null },
        guilds: [],
        verified: {
          role: null,
          discord: null,
          site: asCount(saved?.total),
          week: asCount(saved?.last_7_days),
          newest: typeof saved?.newest === 'string' ? saved.newest : null
        },
        note: null
      };

      if (!config.botToken || !config.guildId) {
        result.note = 'Discord bot is not connected to the site yet. Site verifications are still shown.';
        return json(result);
      }

      const [me, guild, joined] = await Promise.all([
        discord('/users/@me', { token: 'Bot ' + config.botToken }),
        discord(`/guilds/${config.guildId}?with_counts=true`, { token: 'Bot ' + config.botToken }),
        discord('/users/@me/guilds?limit=200', { token: 'Bot ' + config.botToken })
      ]);
      result.guilds = guildList(joined.status === 200 ? joined.data : []);
      if (me.status === 200 && me.data) {
        result.bot = { username: me.data.username || 'Kubo', avatar: avatarUrl(me.data) };
        result.online = true;
      } else {
        result.online = false;
        result.note = 'The bot token was rejected by Discord. Check DISCORD_BOT_TOKEN on the site.';
      }
      if (guild.status === 200 && guild.data) {
        result.guild = {
          name: typeof guild.data.name === 'string' ? guild.data.name : null,
          members: Number.isInteger(guild.data.approximate_member_count) ? guild.data.approximate_member_count : null,
          online: Number.isInteger(guild.data.approximate_presence_count) ? guild.data.approximate_presence_count : null
        };
        const roles = await roleSnapshot(config.botToken, config.guildId, config.roleId);
        result.verified.role = roles.role;
        result.verified.discord = roles.discord;
        if (roles.denied && !result.note) {
          result.note = 'Discord did not allow a member list, so the verified-role count is hidden. Server totals still come from Discord.';
        }
      } else if (!result.note) {
        result.note = me.status === 200
          ? 'The linked Discord server is unreachable. Transfer can move saved members to a new server the bot has joined.'
          : 'Could not read the Discord server. Check VERIFY_GUILD_ID and that the bot is in the server.';
      }
      return json(result);
    } catch (error) {
      return errorResponse(error);
    }
  }
};
