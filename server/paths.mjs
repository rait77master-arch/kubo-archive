// Public project URLs: /clients/prestige instead of /p/109.
export function slugify(value) {
  const slug = String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
  return slug.length >= 2 ? slug : 'item';
}

function singular(word) {
  if (word.length < 4) return word;
  if (word.endsWith('ies')) return word.slice(0, -3) + 'y';
  if (/(?:s|x|z|ch|sh)es$/.test(word)) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

export function titleSlug(title, categoryName) {
  let slug = slugify(title);
  const cat = slugify(categoryName || '');
  const one = singular(cat);
  for (const tail of [one, cat]) {
    if (tail && tail !== slug && slug.endsWith('-' + tail) && slug.length > tail.length + 1) {
      slug = slug.slice(0, -(tail.length + 1)).replace(/-+$/g, '');
      break;
    }
  }
  return slug.length >= 2 ? slug : slugify(title);
}

// Lowest id in a folder keeps the clean name. Later copies get -id.
export function withPaths(catalog) {
  const categories = Array.isArray(catalog?.categories) ? catalog.categories : [];
  const projects = Array.isArray(catalog?.projects) ? catalog.projects : [];
  const counts = new Map();
  for (const category of categories) {
    const base = slugify(category.name || category.slug || 'filter');
    counts.set(base, (counts.get(base) || 0) + 1);
  }
  const catPath = new Map();
  const catName = new Map();
  for (const category of categories) {
    const base = slugify(category.name || category.slug || 'filter');
    catPath.set(category.slug, counts.get(base) === 1 ? base : String(category.slug || base));
    catName.set(category.slug, category.name || '');
  }
  const buckets = new Map();
  for (const project of projects) {
    const folder = catPath.get(project.category) || 'project';
    const name = titleSlug(project.title, catName.get(project.category));
    const key = folder + '\0' + name;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(project);
  }
  const byId = new Map();
  for (const list of buckets.values()) {
    list.sort((a, b) => a.id - b.id);
    const folder = catPath.get(list[0].category) || 'project';
    const name = titleSlug(list[0].title, catName.get(list[0].category));
    list.forEach((project, index) => {
      byId.set(project.id, index === 0 ? folder + '/' + name : folder + '/' + name + '-' + project.id);
    });
  }
  return {
    ...catalog,
    projects: projects.map(project => ({ ...project, path: byId.get(project.id) || '' }))
  };
}
