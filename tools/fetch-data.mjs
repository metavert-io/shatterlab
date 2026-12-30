// The recorded runs and the packed textures the page plays, from the live demo (about 150 MB to fetch, 258 MB on disk): each file named in
// tools/data-files.json, checked by its size and sha256, into web/public/. Files already there and right are left alone.
//   node tools/fetch-data.mjs            fetch what is missing        (npm run data)
//   node tools/fetch-data.mjs --check    only say what is missing or differs
//   node tools/fetch-data.mjs --list     write tools/data-files.json from what is in web/public (after a bake)
// To make them on your own machine instead: README, "Bake it yourself".
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url)), PUB = resolve(ROOT, 'web/public'), LIST = resolve(ROOT, 'tools/data-files.json');
const FROM = process.env.DATA_URL ?? 'https://demos.metavert.io/shatterlab/', has = k => process.argv.includes('--' + k);
const sha = b => createHash('sha256').update(b).digest('hex');

if (has('list')) {
  const files = [], walk = d => { for (const e of readdirSync(resolve(PUB, d), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) { const p = `${d}/${e.name}`; if (e.name.startsWith('.')) continue; if (e.isDirectory()) walk(p); else { const b = readFileSync(resolve(PUB, p)); files.push([p, b.length, sha(b)]); } } };
  for (const d of ['assets', 'data']) if (existsSync(resolve(PUB, d))) walk(d);
  writeFileSync(LIST, '[\n' + files.map(f => ' ' + JSON.stringify(f)).join(',\n') + '\n]\n');
  console.log(`${files.length} files listed`);
  process.exit(0);
}

const want = JSON.parse(readFileSync(LIST, 'utf8')), todo = [];
for (const [path, bytes, hash] of want) {
  const file = resolve(PUB, path);
  if (!file.startsWith(PUB + sep)) throw new Error(`${path}: outside web/public`);
  if (existsSync(file) && statSync(file).size === bytes && sha(readFileSync(file)) === hash) continue;
  todo.push([path, bytes, hash, file]);
}
const mb = l => (l.reduce((t, f) => t + f[1], 0) / 1e6).toFixed(1);
console.log(`${want.length} files, ${mb(want)} MB; ${todo.length} to fetch, ${mb(todo)} MB`);
if (has('check')) { for (const f of todo.slice(0, 20)) console.log(`  ${f[0]}`); process.exit(todo.length ? 1 : 0); }
const one = async ([path, bytes, hash, file]) => {
  const r = await fetch(new URL(path, FROM)); if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  const b = Buffer.from(await r.arrayBuffer());
  if (b.length !== bytes || sha(b) !== hash) throw new Error(`${path}: not the file listed (${b.length} bytes, ${bytes} expected)`);
  mkdirSync(dirname(file), { recursive: true }); writeFileSync(file + '.part', b); renameSync(file + '.part', file);
};
let done = 0; const queue = [...todo];
await Promise.all(Array.from({ length: 6 }, async () => { for (let f; (f = queue.shift());) { await one(f); if (++done % 50 === 0) console.log(`  ${done} of ${todo.length}`); } }));
console.log('all there');
