// Public role ids for the Discord /pingpanel. No channel id, no secrets.
import { rpc } from '../server/database.mjs';
import { errorResponse, json } from '../server/http.mjs';

const SNOW = /^\d{17,22}$/;
const pick = id => SNOW.test(id || '') ? id : null;

export default {
  async fetch(request) {
    if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405, { Allow: 'GET' });
    try {
      const setting = await rpc('kubo_setting', { setting_key: 'discord_pings' });
      return json({ allRoleId: pick(setting?.allRoleId), uploadsRoleId: pick(setting?.uploadsRoleId) }, 200, {
        'Cache-Control': 'public, max-age=30'
      });
    } catch (error) {
      return errorResponse(error);
    }
  }
};
