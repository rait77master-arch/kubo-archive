import { rpc } from './database.mjs';
import { withPaths } from './paths.mjs';

export const SITE_NAME = 'Kubo Archive';
// Brand color of the site's default Black theme, used for every glow and accent.
export const THEME = '#f4f4f5';
const HEX = /^#[0-9a-f]{6}$/i;

// Reads one published project and its filter from the public catalog.
async function catalog() {
  return withPaths(await rpc('kubo_catalog', { actor: null }) || { projects: [], categories: [] });
}

function shape(project, catalog) {
  const category = (catalog.categories || []).find(c => c.slug === project.category);
  return {
    id: project.id,
    path: project.path || '',
    title: String(project.title || 'Project'),
    summary: String(project.summary || ''),
    category: category?.name || '',
    color: HEX.test(category?.color || '') ? category.color : '#ffffff',
    version: String(project.version || ''),
    author: project.author?.name || '',
    avatar: httpsUrl(project.author?.avatarUrl) ? project.author.avatarUrl.replace(/\.webp(?=\?|$)/, '.png') : '',
    downloads: Number(project.downloads) || 0,
    files: Array.isArray(project.links) ? project.links.length : 0,
    image: (Array.isArray(project.images) ? project.images : []).find(httpsUrl) || '',
    stamp: String(Date.parse(project.editedAt || project.date) || 0)
  };
}

export async function findProject(rawId) {
  const id = Number(rawId);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const data = await catalog();
  const project = (data.projects || []).find(p => p.id === id);
  return project ? shape(project, data) : null;
}

const PATH = /^[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*$/;

export async function findByPath(raw) {
  const path = String(raw || '').toLowerCase();
  if (!PATH.test(path)) return null;
  const data = await catalog();
  const project = (data.projects || []).find(p => p.path === path);
  return project ? shape(project, data) : null;
}

export function httpsUrl(value) {
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
}

export function compact(n) {
  if (n < 1000) return String(n);
  if (n < 1e6) return (n / 1000).toFixed(n < 1e4 ? 1 : 0).replace(/\.0$/, '') + 'K';
  return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
}

export function clip(text, max) {
  const clean = String(text).replace(/\s+/g, ' ').trim();
  return clean.length > max ? clean.slice(0, max - 1).trimEnd() + '…' : clean;
}
