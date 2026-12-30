// Run the scenes' checks without the CLI (so without trusting the project): import each scene, cook its graph with
// Daedala's own cook (keepGoing: every assert is evaluated), print each assert and exit 1 if any failed. A failing
// assert marked known (its `known: '<date>: <reason>'`) is reported as known with its reason and does not fail the run;
// a known one that passes is reported as fixed (remove its note), as `daedala test` does.
//   node --import ./tools/register.mjs tools/scene-checks.mjs [files or folders]      (npm test; default: scenes/)
// The checks read the recorded runs (web/public/data): without them it says so and stops.
import { existsSync, readdirSync, statSync, readFileSync } from 'node:fs';
import { resolve, relative, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cook } from 'daedala';
import { ROOT } from './daedala-dir.mjs';

const read = f => JSON.parse(readFileSync(resolve(ROOT, f), 'utf8')), chain = 'web/public/data/gauntlet/chain.json', there = f => existsSync(resolve(ROOT, f));
const rows = there(chain) ? read(chain).stations : [], runs = read('web/src/shared/lab.json').stations.map(s => `web/public/${rows.find(r => r.id === s.id)?.data ?? s.data ?? `data/${s.role.toLowerCase()}/${s.id}/`}meta.json`);
const gone = [chain, ...runs].filter(f => !there(f));
if (gone.length) { console.log(`The recorded runs are not here yet (${gone.length} of ${runs.length + 1} missing, ${gone[0]} the first): \`npm run data\` fetches them, then run this again.`); process.exit(1); }

const args = process.argv.slice(2), want = args.length ? args : ['scenes'];
const files = [];
const walk = p => { const st = statSync(p); if (st.isDirectory()) { for (const f of readdirSync(p).sort()) { if (f === 'out' || f.startsWith('.')) continue; walk(join(p, f)); } } else if (/\.(ts|mjs|js)$/.test(p)) files.push(p); };
for (const a of want) walk(resolve(ROOT, a));
let failed = 0, passed = 0, known = 0, fixed = 0, scenes = 0;
for (const f of files) {
  // helpers (no default export graph) are skipped without running them
  if (!/export\s+default\s+graph\s*\(/.test(readFileSync(f, 'utf8'))) continue;
  const G = (await import(pathToFileURL(f).href)).default;
  G.file = f; scenes++;
  const t = performance.now();
  let r;
  const targets = [...G.nodes.values()].filter(n => n.op === 'assert').map(n => n.name);
  if (!targets.length) continue;
  try { r = await cook(G, { cacheDir: resolve(ROOT, '.daedala/cache'), keepGoing: true, targets }); }
  catch (e) { console.log(`FAIL  ${relative(ROOT, f)}: ${e.code ?? ''} ${e.message}`); failed++; continue; }
  for (const a of r.asserts) {
    const ok = !!a.ok, tag = ok ? (a.known ? 'fixed' : 'pass') : a.known ? 'known' : 'FAIL';
    console.log(`${tag.padEnd(5)} ${G.name}.${a.name ?? a.node}  ${JSON.stringify(a.values ?? a.got ?? '').slice(0, 160)}${ok || a.known ? '' : '  ' + JSON.stringify(a.failures ?? a.message ?? a).slice(0, 300)}`);
    if (a.known) console.log(ok ? `      this known failure now passes: remove its known note (was: ${a.known})` : `      known: ${a.known}`);
    if (ok) { passed++; if (a.known) fixed++; } else if (a.known) known++; else failed++;
  }
  console.log(`  ${relative(ROOT, f)}: ${r.asserts.length} checks, ${((performance.now() - t) / 1000).toFixed(1)} s`);
}
console.log(`${scenes} scenes, ${passed} passed${fixed ? ` (${fixed} marked known: remove the notes)` : ''}, ${failed} failed, ${known} known`);
process.exit(failed ? 1 : 0);
