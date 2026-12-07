// /api/discord — public details of the Kubo Discord server for the home banner:
// server name, icon and live member counts, read from the invite.
const INVITE = 'xbPFykgEX4';

export default {
  async fetch() {
    try {
      const response = await fetch(`https://discord.com/api/v10/invites/${INVITE}?with_counts=true`, {
        headers: { 'User-Agent': 'KuboArchive (https://www.kuboarchive.xyz, 1.0)' },
        signal: AbortSignal.timeout(5000)
      });
      if (!response.ok) throw new Error('Discord ' + response.status);
      const invite = await response.json();
      const guild = invite.guild || {};
      const icon = guild.id && guild.icon
        ? `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.${guild.icon.startsWith('a_') ? 'gif' : 'png'}?size=256`
        : null;
      return Response.json({
        name: typeof guild.name === 'string' ? guild.name : null,
        icon,
        members: Number.isInteger(invite.approximate_member_count) ? invite.approximate_member_count : null,
        online: Number.isInteger(invite.approximate_presence_count) ? invite.approximate_presence_count : null
      }, { headers: { 'Cache-Control': 'public, s-maxage=600, stale-while-revalidate=3600' } });
    } catch {
      return Response.json({ name: null, icon: null, members: null, online: null },
        { status: 502, headers: { 'Cache-Control': 'public, s-maxage=60' } });
    }
  }
};
