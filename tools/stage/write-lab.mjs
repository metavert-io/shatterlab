// Write the lab's layout (scenes/lab.ts, the source) to web/src/shared/lab.json, which the page and every role's bake read.
//   node tools/stage/write-lab.mjs           (npm run lab)
//   node tools/stage/write-lab.mjs --check   exit 1 if lab.json is not what scenes/lab.ts gives
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { buildLab } from '../../scenes/lab.ts';

const OUT = new URL('../../web/src/shared/lab.json', import.meta.url);
const text = JSON.stringify(buildLab(), null, 1) + '\n';
if (process.argv.includes('--check')) {
  const same = existsSync(OUT) && readFileSync(OUT, 'utf8') === text;
  console.log(same ? 'lab.json matches scenes/lab.ts' : 'lab.json is stale: run npm run lab');
  process.exit(same ? 0 : 1);
}
writeFileSync(OUT, text);
const lab = JSON.parse(text);
for (const s of lab.stations) console.log(`${String(s.order).padStart(2)} ${s.id.padEnd(10)} x ${s.centre[0].toFixed(2)}  y ${s.centre[1].toFixed(3)}  in ${s.nominal.speedIn.toFixed(1)} m/s at ${(s.nominal.t * 1000).toFixed(0)} ms  ${s.role}`);
console.log(`wrote ${OUT.pathname} (${text.length} bytes)`);
