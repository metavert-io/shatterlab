// SOLIDS' pieces measured in the page as the tour plays them: the tour seeked frame by frame at 60 fps through each of the
// named shots, and at every displayed frame where each baked SOLIDS station's player put each piece's centre and farthest
// vertex (its group.userData.solidsProbe: what went to the GPU). Then, per station: frames whose step is far from its
// neighbours' (over three times the median of the three frames either side, and over 1 mm), how far each centre is from
// the straight line between its kept frames (the bake's own, read with web/src/solids/xf.js), and how much the pieces at
// rest move.
//   node tools/solids/tour-probe.mjs <url> <out.json> [shot,shot,...] [--data web/public/data/solids]
import { createRequire } from 'node:module';
import { writeFileSync, existsSync } from 'node:fs';
import { loadDir } from './motion-check.mjs';
import { decodeMotion, frameAt, STRIDE } from '../../web/src/solids/xf.js';
const { chromium } = createRequire(new URL('../../package.json', import.meta.url).pathname)('playwright');
const a = process.argv.slice(2), url = a[0], out = a[1], shots = (a[2] && !a[2].startsWith('--') ? a[2] : 'plate,ice,wood-side,wood-end,brick,concrete').split(',');
const di = a.indexOf('--data'), dataDir = di >= 0 ? a[di + 1] : null;
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 300)));
await p.goto(url);
await p.waitForFunction(() => window.__shatter?.ready || window.__daedalaReady?.error, null, { timeout: 300000 });
const tour = await p.evaluate(() => window.__shatter.tour);
const frames = n => p.evaluate(n => new Promise(r => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const rec = {};
for (const name of shots) {
  const sh = tour.find(s => s.name === name); if (!sh) { console.log(`no shot ${name}`); continue; }
  const rows = [];
  for (let r = sh.start; r < sh.end; r += 1 / 60) {
    await p.evaluate(r => window.__shatter.seekTour(r), r); await frames(2);
    const got = await p.evaluate(() => { const o = {}; window.__shatter.scene.traverse(g => { const f = g.userData?.solidsProbe; if (f) { const q = f(); o[q.station] = { t: q.t, solid: q.solid, pieces: q.pieces.slice(0, q.solid * 7) }; } }); return { T: window.__shatter.T, o }; });
    rows.push({ r, ...got });
  }
  rec[name] = rows; console.log(`${name}: ${rows.length} frames`);
}
await b.close();

// ---- the analysis
const report = {};
for (const [shot, rows] of Object.entries(rec)) {
  const id = shot, R = { frames: rows.length, flagged: 0, worstFlag: null, offPath: null, restSteps: 0, worstRest: null };
  const seq = rows.map(x => x.o[id]).filter(Boolean);
  if (!seq.length) { report[shot] = R; continue; }
  const P = seq[0].solid;
  let M = null, m = null;
  if (dataDir && existsSync(`${dataDir}/${id}/meta.json`)) { const L = loadDir(`${dataDir}/${id}`); m = L.m; M = decodeMotion(m, L.d); }
  const offs = [];
  for (let pc = 0; pc < P; pc++) {
    for (const off of [0, 3]) {
      const steps = []; for (let j = 1; j < seq.length; j++) { const A = seq[j - 1].pieces, B = seq[j].pieces; steps.push(Math.hypot(B[pc * 7 + off] - A[pc * 7 + off], B[pc * 7 + off + 1] - A[pc * 7 + off + 1], B[pc * 7 + off + 2] - A[pc * 7 + off + 2])); }
      for (let j = 0; j < steps.length; j++) {
        if (!(seq[j].pieces[pc * 7 + 6] > 0.5 && seq[j + 1].pieces[pc * 7 + 6] > 0.5)) continue;
        // (only while the pieces are drawn: before the first crack opens the whole target shows and they are not posed)
        if (M && (frameAt(m, seq[j].t) < 0 || frameAt(m, seq[j + 1].t) < 0)) continue;
        const nb = []; for (let i = Math.max(0, j - 3); i <= Math.min(steps.length - 1, j + 3); i++) if (i !== j) nb.push(steps[i]);
        nb.sort((x, y) => x - y); const med = nb[nb.length >> 1] ?? 0;
        if (steps[j] > 3 * med && steps[j] > 1e-3) { R.flagged++; const ratio = steps[j] / Math.max(med, 1e-6); if (!R.worstFlag || steps[j] > R.worstFlag.mm / 1000) R.worstFlag = { piece: pc, point: off ? 'rim' : 'centre', mm: +(steps[j] * 1000).toFixed(2), neighboursMedian_mm: +(med * 1000).toFixed(2), ratio: +ratio.toFixed(1), t: +seq[j + 1].t.toFixed(6), frame: M ? +frameAt(m, seq[j + 1].t).toFixed(2) : null }; }
      }
    }
    if (M) {
      // (off the straight line between the kept frames' centres; and still at rest once settled within 1 mm of its end)
      const NP = M.P, FT = M.FT, F = M.F, e = ((FT - 1) * NP + pc) * STRIDE;
      let settle = FT - 1; while (settle > m.frames && Math.hypot(F[((settle - 1) * NP + pc) * STRIDE] - F[e], F[((settle - 1) * NP + pc) * STRIDE + 1] - F[e + 1], F[((settle - 1) * NP + pc) * STRIDE + 2] - F[e + 2]) < 1e-3) settle--;
      for (let j = 0; j < seq.length; j++) {
        const fr = frameAt(m, seq[j].t); if (fr < 0 || !(seq[j].pieces[pc * 7 + 6] > 0.5)) continue;
        const r = M.restFrom?.[pc] ?? FT; let k0 = Math.min(FT - 1, Math.floor(fr)), u = fr - k0; if (k0 >= r) { k0 = r; u = 0; }
        const k1 = Math.min(FT - 1, k0 + 1), g0 = (k0 * NP + pc) * STRIDE, g1 = (k1 * NP + pc) * STRIDE, c = seq[j].pieces;
        offs.push(Math.hypot(...[0, 1, 2].map(q => c[pc * 7 + q] - (F[g0 + q] + (F[g1 + q] - F[g0 + q]) * u))));
        if (j > 0 && fr >= settle && frameAt(m, seq[j - 1].t) >= settle) {
          const A = seq[j - 1].pieces, st = Math.max(...[0, 3].map(o => Math.hypot(c[pc * 7 + o] - A[pc * 7 + o], c[pc * 7 + o + 1] - A[pc * 7 + o + 1], c[pc * 7 + o + 2] - A[pc * 7 + o + 2])));
          if (st > 1e-4) { R.restSteps++; if (!R.worstRest || st > R.worstRest.mm / 1000) R.worstRest = { piece: pc, mm: +(st * 1000).toFixed(3), t: +seq[j].t.toFixed(5) }; }
        }
      }
    }
  }
  if (offs.length) { offs.sort((x, y) => x - y); R.offPath = { median_mm: +(offs[offs.length >> 1] * 1000).toFixed(3), p95_mm: +(offs[Math.floor(offs.length * 0.95)] * 1000).toFixed(2), max_mm: +(offs[offs.length - 1] * 1000).toFixed(1), over1mm: offs.filter(x => x > 1e-3).length, of: offs.length }; }
  report[shot] = R;
  console.log(shot, JSON.stringify(R));
}
writeFileSync(out, JSON.stringify({ report, rec }));
