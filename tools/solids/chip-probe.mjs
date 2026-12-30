// SOLIDS' dust chips as the camera sees them, in the page: at each 60 fps frame of the tour from r0 to r1, the chip that
// looks biggest (its drawn length over its distance from the camera, times its near fade) from the player's own
// chipsSeen. Fails if a chip is drawn (not faded out) nearer the camera than the player's fade-out distance, 0.1 m.
//   node tools/solids/chip-probe.mjs <url> <r0> <r1>     e.g. "http://127.0.0.1:4487/?mute" 148.4 149.4
import { createRequire } from 'node:module';
const { chromium } = createRequire(new URL('../../package.json', import.meta.url).pathname)('playwright');
const [url, r0, r1] = [process.argv[2], +process.argv[3], +process.argv[4]];
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto(url);
await p.waitForFunction(() => window.__shatter?.ready, null, { timeout: 240000 });
await new Promise(r => setTimeout(r, 1500));
const frames = n => p.evaluate(n => new Promise(r => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
let nearest = Infinity, worst = 0;
for (let k = 0; r0 + k / 60 <= r1 + 1e-9; k++) {
  const r = r0 + k / 60;
  await p.evaluate(r => window.__shatter.seekTour(r), r); await frames(3);
  const got = await p.evaluate(() => { const o = []; window.__shatter.scene.traverse(g => { const f = g.userData?.solidsProbe; if (f) { const q = f(); if (q.chips) o.push({ station: q.station, t: q.t, cam: q.chips.camera, drawn: q.chips.drawn, top: q.chips.biggest[0] }); } }); return { T: window.__shatter.T, shot: window.__shatter.shot, o }; });
  const best = got.o.filter(x => x.top).sort((a, c) => c.top.seen - a.top.seen)[0];
  for (const x of got.o) if (x.top && x.top.fade > 0) worst = Math.max(worst, x.top.seen);
  if (best && best.top.fade > 0) nearest = Math.min(nearest, best.top.dist);
  console.log(JSON.stringify({ r: +r.toFixed(3), T: +(got.T * 1000).toFixed(2), shot: got.shot, best: best && { station: best.station, t: +best.t.toFixed(4), j: best.top.j, sizeMm: +(best.top.size * 1000).toFixed(2), lenMm: +(best.top.len * 1000).toFixed(2), distM: +best.top.dist.toFixed(4), fade: +best.top.fade.toFixed(3), angleDeg: +(best.top.angle * 180 / Math.PI).toFixed(2), cam: best.cam.map(x => +x.toFixed(3)), p: best.top.p.map(x => +x.toFixed(3)) } }));
}
await b.close();
// (the probe's nearest is that of the biggest-looking chip each frame; the player's fade makes any chip under 0.1 m invisible)
console.log(`biggest-looking chip at most ${(worst * 180 / Math.PI).toFixed(2)} deg across (seen); nearest of those drawn ${nearest.toFixed(3)} m`);
process.exit(nearest >= 0.1 ? 0 : 1);
