// BONDS: bake a steel panel creasing in the Press (item 9b): a 150 x 200 mm plate of 0.8 mm DC04 deep-drawing steel stood on
// its edge between the press's plates, clamped along its bottom and top edges (as a press's jaws hold it), crushed edgewise
// (Daedala's thin shell: membranes and hinges that yield and harden). It buckles as a column clamped at both ends, then
// folds into plastic creases that stay. Quasi-static, as the can: the points 100 times heavier, the press ramped smoothly
// to 1 mm/s until it has buckled (1 mm: a plate this stiff, pressed faster, is squeezed before it can bow), then to 2 cm/s
// for the crush (faster, the heavier points' inertia would show on the gauge); frames every 0.25 mm of press travel.
// Check: the buckling load between the bowed plate's first yield (Ayrton-Perry) and Euler's for a plate clamped at both
// ends, P = 4 pi^2 E I / L^2 (I = b t^3 / 12), with a 2 mm bow over its 200 mm (chosen: a sheet stood in a press is never
// straight; a smaller bow, pressed at this speed, overshoots Euler: the heavier points cannot bow out in time).
// Writes web/public/data/bonds/press-panel/: meta.json (points, frames, travel and load per frame, the peak and Euler's load),
// positions i16x3 [frame][point] quantised in meta.box, tris u32x3. Placed on the origin (the press bed at y = 0).
//   node --import ./tools/register.mjs tools/bonds/bake-press-panel.mjs [crushMm=40] [edge=0.004] [slow=0.001] [slowTo=0.001] [fast=0.02] [bow=0.002]
import { createShell, recordShell, shellSheet, SHELL_MATERIALS } from 'daedala/solvers/shell';
import { mkdirSync, writeFileSync } from 'node:fs';
import { ROOT } from '../daedala-dir.mjs';

const arg = Object.fromEntries(process.argv.slice(2).map(a => a.split('=')));
const crush = (+(arg.crushMm ?? 40)) / 1000, edge = +(arg.edge ?? 0.004), out = ROOT + (arg.out ?? 'web/public/data/bonds/press-panel');
const mat = SHELL_MATERIALS.steelDC04, t = mat.thickness, W = 0.15, L = 0.2;
const sh = shellSheet({ size: [W, L], center: [0, L / 2, 0], edge, axis: 'z' });
const n = sh.P.length / 3, P = Float64Array.from(sh.P), bow = +(arg.bow ?? 0.002);
for (let i = 0; i < n; i++) P[i * 3 + 2] += bow * Math.sin(Math.PI * P[i * 3 + 1] / L);   // (out of plane: z)
const bottom = [], top = [];
for (let i = 0; i < n; i++) { if (P[i * 3 + 1] < 1e-6) bottom.push(i); if (P[i * 3 + 1] > L - 1e-6) top.push(i); }
let travel = 0, tFast = null;
const slow = +(arg.slow ?? 0.001), fast = +(arg.fast ?? 0.02);
const speed = tt => {
  const r = Math.min(1, tt / 0.02), v = slow * r * r * (3 - 2 * r);
  if (tFast == null && travel > +(arg.slowTo ?? 0.001)) tFast = tt;
  const q = tFast == null ? 0 : Math.min(1, (tt - tFast) / 0.004);
  return v + (fast - slow) * q * q * (3 - 2 * q);
};
const s = createShell({ P, tris: sh.tris, material: mat, thickness: t, gravity: 0, massScale: 100, damping: 200, selfContact: true,
  platens: [{ point: [0, 0, 0], normal: [0, 1, 0], velocity: [0, 0, 0], clamp: bottom }, { point: [0, L, 0], normal: [0, -1, 0], velocity: tt => [0, -speed(tt), 0], clamp: top }] });
const rec = recordShell(s), loads = [], travels = [];
let next = 0, peak = 0, peakAt = 0, smooth = 0; const T0 = performance.now(), every = 0.00025;
rec.capture(); loads.push(0); travels.push(0); next += every;
while (travel < crush) {
  s.step(1e-4); travel = s.platens[1].travel;
  // (the buckling load: the most the plate carries while pressed slowly, the load averaged over a millisecond so a single
  // step's ring is not taken for it)
  smooth += (s.platens[1].load - smooth) * 0.1;
  if (tFast == null && smooth > peak) { peak = smooth; peakAt = travel; }
  if (travel >= next) { rec.capture(); loads.push(s.platens[1].load); travels.push(travel); next += every; }
}
const r = rec.finish(), I = W * t ** 3 / 12, A0 = W * t, euler = 4 * Math.PI ** 2 * mat.E * I / L ** 2;
// the load at which the bowed plate first yields (Ayrton and Perry: the axial stress plus the bending of the bow, grown by
// 1 / (1 - P / P_E), reaching the yield stress): (fy - P / A)(1 - P / P_E) = P e0 (t / 2) / I, solved by bisection
let lo = 0, hi = euler; for (let k = 0; k < 60; k++) { const P = (lo + hi) / 2; if ((mat.yield - P / A0) * (1 - P / euler) > P * bow * (t / 2) / I) lo = P; else hi = P; }
const perry = lo;
const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
for (let i = 0; i < r.positions.length; i += 3) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], r.positions[i + c]); mx[c] = Math.max(mx[c], r.positions[i + c]); }
const q = new Int16Array(r.positions.length);
for (let i = 0; i < q.length; i++) { const c = i % 3; q[i] = Math.round((r.positions[i] - mn[c]) / Math.max(mx[c] - mn[c], 1e-9) * 65534 - 32767); }
mkdirSync(out, { recursive: true });
writeFileSync(`${out}/positions`, Buffer.from(q.buffer));
writeFileSync(`${out}/tris`, Buffer.from(Uint32Array.from(r.tris).buffer));
const meta = {
  station: 'press-panel', solver: 'Thin shell: membranes and hinges that yield and harden (von Mises), self-contact (daedala/solvers/shell)', material: `${mat.name}, ${t * 1e3} mm`,
  size: [W, L], box: { min: mn, max: mx }, points: r.points, frames: r.frames, by: 'travel (m)', travel: travels.map(x => +x.toFixed(6)), load: loads.map(x => +x.toFixed(1)),
  peakLoad: +peak.toFixed(1), eulerLoad: +euler.toFixed(1), firstYieldLoad: +perry.toFixed(1),
  checks: { buckling: { peak: +peak.toFixed(1), atTravelMm: +(peakAt * 1e3).toFixed(3), euler: +euler.toFixed(1), firstYield: +perry.toFixed(1), bowMm: bow * 1e3, holds: peak >= perry && peak <= euler, source: 'between the load at which the bowed plate first yields (Ayrton and Perry 1886) and Euler\'s for a column clamped at both ends, P = 4 pi^2 E I / L^2 (Timoshenko and Gere 1961, Theory of Elastic Stability, 2.4); the plastic hinge carries it past first yield' } },
  timing: { bakeSeconds: +((performance.now() - T0) / 1000).toFixed(1) },
};
writeFileSync(`${out}/meta.json`, JSON.stringify(meta));
console.log({ frames: r.frames, points: r.points, peak, euler, seconds: meta.timing.bakeSeconds });
