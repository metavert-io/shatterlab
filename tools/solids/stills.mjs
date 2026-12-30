// SOLIDS' stations as stills in the preview page (Chromium, WebGPU): each at a few moments (intact, breaking, flying, at
// rest), tiled one row a station. Needs the dev server on port 4486 (PORT=4486).
//   node tools/solids/stills.mjs <out.png> [--query nomaps] [--url http://127.0.0.1:4486] [stations...]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const a = process.argv.slice(2), out = a[0], qi = a.indexOf('--query'), extra = qi >= 0 ? '&' + a[qi + 1] : '', ui = a.indexOf('--url'), URL0 = ui >= 0 ? a[ui + 1] : 'http://127.0.0.1:4486';
const ids = a.slice(1).filter((x, i, A) => !x.startsWith('--') && A[i - 1] !== '--query' && A[i - 1] !== '--url');
const S = ids.length ? ids : ['plate', 'ice', 'wood-side', 'wood-end', 'brick', 'concrete'];
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const dir = out.replace(/\.png$/, '') + '-frames'; mkdirSync(dir, { recursive: true });
const files = [];
for (const id of S) {
  const meta = await (await fetch(`${URL0}/data/solids/${id}/meta.json`)).json();
  for (const [k, t] of [[0, meta.tContact - 0.002], [1, meta.tHandoff], [2, meta.tHandoff + 0.03], [3, 1.1]].entries()) {
    const p = await b.newPage({ viewport: { width: 960, height: 600 } });
    await p.goto(`${URL0}/src/solids/preview.html?station=${id}&t=${t[1]}${extra}`);
    await p.waitForFunction(() => window.__solids?.ready, null, { timeout: 120000 });
    // (past the loading screen's fade and the first frames' pipeline and texture uploads)
    await p.evaluate(() => new Promise(r => { let n = 0; const f = () => (++n > 90 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }));
    await p.waitForTimeout(2500);
    const f = `${dir}/${id}-${k}.png`; await p.screenshot({ path: f }); files.push(f); await p.close();
  }
  console.log(id);
}
await b.close();
execFileSync('magick', ['montage', ...files, '-tile', `4x${S.length}`, '-geometry', '480x300+3+3', '-background', '#111', out]);
console.log('wrote', out);
