// Posts a new project into the Discord channel chosen on the Bot page.
// The message is the role ping plus the project link. Discord builds the
// preview from the page, the same card as pasting the link by hand.
import { rpc } from './database.mjs';
import { discord } from './restore.mjs';
import { findProject } from './share.mjs';

const SNOW = /^\d{17,22}$/;

export async function announceProject(id, origin) {
  const setting = await rpc('kubo_setting', { setting_key: 'discord_pings' });
  const channel = SNOW.test(setting?.channelId || '') ? setting.channelId : '';
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!channel || !token) return;
  const project = await findProject(id);
  if (!project?.path) return;
  const role = SNOW.test(setting?.uploadsRoleId || '') ? setting.uploadsRoleId : '';
  const url = String(origin || '').replace(/\/$/, '') + '/p/' + project.id;
  const sent = await discord('/channels/' + channel + '/messages', {
    method: 'POST',
    token: 'Bot ' + token,
    body: {
      content: (role ? '<@&' + role + '>\n' : '') + url,
      allowed_mentions: { parse: [], roles: role ? [role] : [] }
    }
  });
  if (sent.status >= 400) console.error('Project announcement rejected', sent.status, sent.data?.code);
}
