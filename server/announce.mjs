// Posts a new-project card into the Discord channel chosen on the Bot page.
import { rpc } from './database.mjs';
import { discord } from './restore.mjs';
import { findProject, clip } from './share.mjs';

const SNOW = /^\d{17,22}$/;

export async function announceProject(id, origin) {
  const setting = await rpc('kubo_setting', { setting_key: 'discord_pings' });
  const channel = SNOW.test(setting?.channelId || '') ? setting.channelId : '';
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!channel || !token) return;
  const project = await findProject(id);
  if (!project?.path) return;
  const roles = [setting.allRoleId, setting.uploadsRoleId].filter(role => SNOW.test(role || ''));
  const url = String(origin || '').replace(/\/$/, '') + '/' + project.path;
  const color = /^#[0-9a-f]{6}$/i.test(project.color || '') ? parseInt(project.color.slice(1), 16) : 0xf4f4f5;
  const sent = await discord('/channels/' + channel + '/messages', {
    method: 'POST',
    token: 'Bot ' + token,
    body: {
      content: roles.length ? roles.map(role => '<@&' + role + '>').join(' ') : undefined,
      allowed_mentions: { parse: [], roles },
      embeds: [{
        title: project.title.slice(0, 256),
        url,
        description: clip(project.summary || 'New project on Kubo Archive.', 300),
        color,
        author: { name: project.category || 'Kubo Archive' },
        ...(project.image ? { image: { url: project.image } } : {})
      }]
    }
  });
  if (sent.status >= 400) console.error('Project announcement rejected', sent.status, sent.data?.code);
}
