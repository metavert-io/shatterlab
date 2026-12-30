// BONDS: bake an aluminium drinks can crushed axially in the Press (item 9b). Quasi-static: the points 100 times heavier, the
// press ramped smoothly to 5 cm/s until the wall has collapsed (the measured check's regime), then to 1 m/s for the crush.
// Frames by press travel (the run is quasi-static, so time in it means nothing to a viewer): every 0.02 mm (or each solver
// step, once the press is faster) through the first 1.5 mm, where the wall goes from smooth through its peak to the first
// folds, then every 0.25 mm. The page plays the platen down an approach gap first (meta.approach), so the can is seen whole
// and the platen meeting it before any load; meta.tHit is the peak's time as played (the approach and the peak's travel
// at the page's 10 mm/s).
// Writes web/public/data/bonds/can/: meta.json (points, frames, travel and load per frame, the peak and its source),
// positions i16x3 [frame][point] quantised in meta.box, tris u32x3. Placed at the origin (STAGE moves it onto the Press).
// node --import ./tools/register.mjs tools/bonds/bake-can.mjs [crushMm=60] [out=web/public/data/bonds/can]
import { createShell, recordShell, shellCan, SHELL_MATERIALS } from 'daedala/solvers/shell';
import { mkdirSync, writeFileSync } from 'node:fs';
import { ROOT } from '../daedala-dir.mjs';
const arg = Object.fromEntries(process.argv.slice(2).map(a => a.split('=')));
const crush = (+(arg.crushMm ?? 60)) / 1000, out = ROOT + (arg.out ?? 'web/public/data/bonds/can'), every = x => x < 0.0015 ? 0.00002 : 0.00025, approach = 0.006;
const mat = SHELL_MATERIALS.can3104, t = mat.thickness;
const can = shellCan({ radius: 0.033, height: 0.115, segments: 96, thickness: t, nu: mat.nu, imperfection: t, seed: 1 });
const pinned = new Uint8Array(can.P.length / 3); for (const i of can.bottom) pinned[i] = 1;
let travel = 0, tFast = null;
const speed = tt => {
  const r = Math.min(1, tt / 0.002), v = 0.05 * r * r * (3 - 2 * r);
  if (tFast == null && travel > 0.0004) tFast = tt;
  const q = tFast == null ? 0 : Math.min(1, (tt - tFast) / 0.002);
  return v + 0.95 * q * q * (3 - 2 * q);
};
const s = createShell({ P: can.P, tris: can.tris, material: mat, thickness: t, pinned, gravity: 0, massScale: 100, damping: 200, selfContact: true,
  platens: [{ point: [0, 0.115, 0], normal: [0, -1, 0], velocity: tt => [0, -speed(tt), 0], clamp: can.top }] });
const rec = recordShell(s, { plastic: true }), loads = [], travels = [];
let next = 0, peak = 0, peakTravel = 0; const t0 = performance.now();
rec.capture(); loads.push(0); travels.push(0); next += every(0);
while (travel < crush) {
  s.step(1e-4); travel = s.platens[0].travel;
  if (travel < 0.0004 && s.platens[0].load > peak) { peak = s.platens[0].load; peakTravel = travel; }
  if (travel >= next) { rec.capture(); loads.push(s.platens[0].load); travels.push(travel); next = Math.max(next + every(next), travel + every(travel) * 0.5); }
}
const r = rec.finish();
mkdirSync(out, { recursive: true });
const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
for (let i = 0; i < r.positions.length; i += 3) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], r.positions[i + c]); mx[c] = Math.max(mx[c], r.positions[i + c]); }
const q = new Int16Array(r.positions.length);
for (let i = 0; i < q.length; i++) { const c = i % 3; q[i] = Math.round((r.positions[i] - mn[c]) / Math.max(mx[c] - mn[c], 1e-9) * 65534 - 32767); }
writeFileSync(`${out}/positions`, Buffer.from(q.buffer));
writeFileSync(`${out}/tris`, Buffer.from(Uint32Array.from(r.tris).buffer));
writeFileSync(`${out}/meta.json`, JSON.stringify({ station: 'can', solver: 'Thin shell: membranes and hinges that yield and harden (von Mises), self-contact (daedala/solvers/shell)', material: '3104-H19 can body, 0.095 mm', box: { min: mn, max: mx }, points: r.points, frames: r.frames, by: 'travel (m)', approach, tHit: +((approach + peakTravel) / 0.01).toFixed(4), peakTravel: +peakTravel.toExponential(4), duration: +((approach + travels[travels.length - 1]) / 0.01).toFixed(4), travel: travels, load: loads.map(x => +x.toFixed(1)),
  peakLoad: +peak.toFixed(1), measuredPeak: 1031, source: 'Wedrychowicz, Kustra and Milenin, Materials 16 (2023) 6603', bakeSeconds: +((performance.now() - t0) / 1000).toFixed(1) }, null, 1));
console.log({ frames: r.frames, points: r.points, peak, seconds: (performance.now() - t0) / 1000 });
