// Fetch photographed materials and studio HDRIs from Poly Haven (polyhaven.com: every asset CC0, public domain) through
// its API (api.polyhaven.com), and pack them for the page:
//   web/public/assets/textures/<name>_color.webp    base colour (sRGB)
//   web/public/assets/textures/<name>_normal.webp   normal map (OpenGL convention: green up)
//   web/public/assets/textures/<name>_orm.webp      R ambient occlusion, G roughness, B metalness (Poly Haven's "arm" map)
//   web/public/assets/textures/<name>_disp.webp     displacement (height), when the table asks for it
//   web/public/assets/hdri/<name>.hdr               an HDRI (Radiance RGBE), as Poly Haven gives it
// and CREDITS.md (each asset's name, its authors and its page). The downloads go to assets-src/polyhaven/<id>/, each asset
// in its own folder; both that and web/public/assets/ are git-ignored: this script makes them. Needs ImageMagick (magick).
//
// What to fetch: tools/assets/<role>.json, one file a role (the family of targets that uses them):
//   { "textures": { "<name>": { "id": "<Poly Haven id>", "size": 2048, "disp": false } },
//     "hdris":    { "<name>": { "id": "<Poly Haven id>", "res": "2k" } } }
// <name> is what the page loads (web/src/shared/assets.js: materialMaps(THREE, '<name>'), studioEnvironment(...)); size the
// packed maps' edge in pixels (the download is 2k; 1024 halves the page's texture memory to a quarter).
//
//   node tools/fetch-assets.mjs                 everything in tools/assets/*.json
//   node tools/fetch-assets.mjs --role SOLIDS   one role's table
//   node tools/fetch-assets.mjs --only floor,alu  some names
//   node tools/fetch-assets.mjs --search oak    Poly Haven's ids with "oak" in their id or name (textures and HDRIs)
//   node tools/fetch-assets.mjs --force         download and pack again
import { existsSync, mkdirSync, writeFileSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const ROOT = new URL('..', import.meta.url).pathname;
const SRC = ROOT + 'assets-src/polyhaven/', OUT = ROOT + 'web/public/assets/', TABLES = ROOT + 'tools/assets/';
const API = 'https://api.polyhaven.com', UA = { 'User-Agent': 'shatterlab-asset-fetch/1.0' };   // (Poly Haven asks API users for a User-Agent)
const args = process.argv.slice(2), opt = k => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : null; }, has = k => args.includes('--' + k);
const getJson = async url => { const r = await fetch(url, { headers: UA }); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); return r.json(); };
const download = async (url, file) => {
  if (existsSync(file) && statSync(file).size > 0 && !has('force')) return;
  const r = await fetch(url, { headers: UA }); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  writeFileSync(file, Buffer.from(await r.arrayBuffer()));
};
const magick = (...a) => execFileSync('magick', a, { stdio: ['ignore', 'ignore', 'inherit'] });

if (has('search')) {
  const q = opt('search').toLowerCase();
  for (const t of ['textures', 'hdris']) {
    const all = await getJson(`${API}/assets?t=${t}`);
    console.log(`${t}:`, Object.entries(all).filter(([id, a]) => id.includes(q) || (a.name ?? '').toLowerCase().includes(q)).map(([id]) => id).join(' ') || '(none)');
  }
  process.exit(0);
}

// the tables: every role's, or one
const files = readdirSync(TABLES).filter(f => f.endsWith('.json') && (!opt('role') || f === opt('role') + '.json'));
const only = opt('only')?.split(',') ?? null;
const textures = [], hdris = [];
for (const f of files) {
  const t = JSON.parse(readFileSync(TABLES + f, 'utf8')), role = f.replace(/\.json$/, '');
  for (const [name, a] of Object.entries(t.textures ?? {})) if (!only || only.includes(name)) textures.push({ name, role, ...a });
  for (const [name, a] of Object.entries(t.hdris ?? {})) if (!only || only.includes(name)) hdris.push({ name, role, ...a });
}
mkdirSync(OUT + 'textures', { recursive: true }); mkdirSync(OUT + 'hdri', { recursive: true });
const credits = new Map();
const infoOf = async id => { if (!credits.has(id)) { const i = await getJson(`${API}/info/${id}`); credits.set(id, { name: i.name, authors: Object.keys(i.authors ?? {}), type: i.type === 0 ? 'HDRI' : 'texture' }); } return credits.get(id); };

for (const a of textures) {
  const dir = SRC + a.id + '/'; mkdirSync(dir, { recursive: true });
  const filesOf = await getJson(`${API}/files/${a.id}`), at = key => filesOf[key]?.['2k']?.jpg?.url ?? filesOf[key]?.['2k']?.png?.url ?? null;
  const want = { color: at('Diffuse'), normal: at('nor_gl'), arm: at('arm'), ao: at('AO'), rough: at('Rough'), metal: at('Metal'), disp: at('Displacement') };
  if (!want.color || !want.normal) throw new Error(`${a.name}: ${a.id} has no 2k diffuse or OpenGL normal map`);
  const local = {};
  for (const [k, url] of Object.entries(want)) if (url && (k !== 'disp' || a.disp)) { local[k] = dir + url.split('/').pop(); await download(url, local[k]); }
  const S = a.size ?? 2048, R = `${S}x${S}!`, out = OUT + `textures/${a.name}`;
  magick(local.color, '-resize', R, '-quality', '90', out + '_color.webp');
  magick(local.normal, '-resize', R, '-quality', '95', out + '_normal.webp');
  // ORM: Poly Haven's arm map where there is one; else AO, roughness and metalness put together (missing ones flat)
  if (local.arm) magick(local.arm, '-resize', R, '-quality', '92', out + '_orm.webp');
  else {
    const ch = (file, fill) => file ? [file, '-resize', R, '-colorspace', 'gray'] : ['-size', `${S}x${S}`, `xc:${fill}`];
    magick(...ch(local.ao, 'white'), ...ch(local.rough, 'gray50'), ...ch(local.metal, 'black'), '-combine', '-quality', '92', out + '_orm.webp');
  }
  if (local.disp) magick(local.disp, '-resize', R, '-colorspace', 'gray', '-quality', '90', out + '_disp.webp');
  const c = await infoOf(a.id);
  console.log(`${a.role.padEnd(7)} ${a.name.padEnd(14)} ${a.id} ${S}px${local.disp ? ' +disp' : ''}  (${c.name}, ${c.authors.join(', ')})`);
}
for (const a of hdris) {
  const dir = SRC + a.id + '/'; mkdirSync(dir, { recursive: true });
  const filesOf = await getJson(`${API}/files/${a.id}`), res = a.res ?? '2k', url = filesOf.hdri?.[res]?.hdr?.url;
  if (!url) throw new Error(`${a.name}: ${a.id} has no ${res} .hdr`);
  const file = dir + url.split('/').pop(); await download(url, file);
  writeFileSync(OUT + `hdri/${a.name}.hdr`, readFileSync(file));
  const c = await infoOf(a.id);
  console.log(`${a.role.padEnd(7)} ${a.name.padEnd(14)} ${a.id} HDRI ${res}  (${c.name}, ${c.authors.join(', ')})`);
}

// CREDITS.md: every asset any table names (not only those fetched this run)
const all = [];
for (const f of readdirSync(TABLES).filter(f => f.endsWith('.json'))) {
  const t = JSON.parse(readFileSync(TABLES + f, 'utf8')), role = f.replace(/\.json$/, '');
  for (const [name, a] of [...Object.entries(t.textures ?? {}), ...Object.entries(t.hdris ?? {})]) all.push({ name, role, id: a.id });
}
const USED = { BONDS: 'brick walls, beam, metal', GLASS: "the bottle's test frame", SOLIDS: 'wood, clay, concrete, porcelain', STAGE: 'the lab' }, rows = [];
for (const a of all) { const c = await infoOf(a.id); rows.push(`| ${a.name} | ${USED[a.role] ?? a.role} | [${c.name}](https://polyhaven.com/a/${a.id}) | ${c.type} | ${c.authors.join(', ')} |`); }
writeFileSync(ROOT + 'CREDITS.md', `# Credits

Photographed materials and HDRIs from [Poly Haven](https://polyhaven.com), all CC0 1.0 (public domain); fetched and
packed by \`node tools/fetch-assets.mjs\` from the tables in \`tools/assets/\`.

| In the page | Used by | Poly Haven asset | Kind | Authors |
|---|---|---|---|---|
${rows.join('\n')}
`);
console.log(`CREDITS.md: ${rows.length} assets`);
