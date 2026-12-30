// BONDS: bake a sheet held in a frame and struck by the ball (web/src/bonds/tear-sim.js: Daedala's cloth solver tearing,
// its measured paper, cardboard and woven cotton), 1,000 frames a second with the substeps the material needs. A single
// shot: lab.json's 'tear' station if there is one, else a spot of our own beside the line. Writes
// web/public/data/bonds/<out>/: meta.json { station, solver, material, fps, frames, duration, ballIn, ballOut, events,
// points, triangles, box, cuts, tearLengthMm, checks }, positions i16x3 [frame][point] quantised in meta.box (every point
// of the torn sheet in every frame: a copy where its point was until it parted), tris u32x3 (the final triangles),
// root u32 (the input point each comes from, for uv), ball f32x6 [frame].
//   node --import ./tools/register.mjs tools/bonds/bake-tear.mjs [--material paper|cardboard|fabric] [--speed m/s]
//     [--spacing m] [--seconds s] [--out name]
import { mkdirSync, writeFileSync } from 'node:fs';
import { ROOT } from '../daedala-dir.mjs';
import { lab } from '../../web/src/shared/lab.js';
import { createTearSim, TEAR_SOLVER } from '../../web/src/bonds/tear-sim.js';
import { tornFrames } from 'daedala/solvers/cloth';

const a = process.argv.slice(2), A = {};
for (let i = 0; i < a.length; i++) if (a[i].startsWith('--')) A[a[i].slice(2)] = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true;
const material = A.material ?? 'paper', speed = +(A.speed ?? 20), spacing = +(A.spacing ?? 0.005), seconds = +(A.seconds ?? 0.06);
const st = lab.stations.find(s => s.id === 'tear-' + material) ?? lab.stations.find(s => s.id === 'tear') ?? { id: 'tear-' + material, role: 'BONDS', centre: [11.6, 0.9, 2.4] };
const out = ROOT + `web/public/data/bonds/${A.out ?? 'tear-' + material}/`;
mkdirSync(out, { recursive: true });
const R = lab.ball.diameter / 2, ballIn = { t: 0, p: [st.centre[0] - R - 0.01, st.centre[1], st.centre[2]], v: [speed, 0, 0], speedOverride: speed };
const T0 = performance.now(), sim = createTearSim(st, { material, spacing, ballIn: { p: ballIn.p, v: ballIn.v }, ball: lab.ball });
// substeps: the stiffest edge's own step (XPBD keeps its stretch within a few per cent at about 4 us for 80 g/m^2 paper at 4 mm)
const fps = 1000, substeps = Math.max(20, +(A.substeps ?? (material === "fabric" ? 120 : 250))), frames = Math.round(seconds * fps) + 1;
const frameP = [], ball = [];
const capture = () => { frameP.push(Float32Array.from(sim.cloth.P.subarray(0, sim.cloth.n * 3))); ball.push(...sim.ball.p, ...sim.ball.v); };
capture();
for (let f = 1; f < frames; f++) { sim.step(1 / fps, substeps); capture(); }
const c = sim.cloth, n = c.n, all = tornFrames(frameP, c.parent, n);
const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
for (let i = 0; i < all.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], all[i + k]); mx[k] = Math.max(mx[k], all[i + k]); }
const q = new Int16Array(all.length);
for (let i = 0; i < q.length; i++) { const k = i % 3; q[i] = Math.round((all[i] - mn[k]) / Math.max(mx[k] - mn[k], 1e-9) * 65534 - 32767); }
let len = 0; for (const e of c.cutEdges()) { const [p0, p1] = e.points, P0 = sim.sheet.P; len += Math.hypot(P0[p0 * 3] - P0[p1 * 3], P0[p0 * 3 + 1] - P0[p1 * 3 + 1]); }
const tris = Uint32Array.from(c.tris.subarray ? c.tris.subarray(0, c.tris.length) : c.tris);
const w = (nm, arr) => { writeFileSync(out + nm, Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength)); return arr.byteLength; };
let bytes = w('positions', q) + w('tris', tris) + w('root', Uint32Array.from(c.root.subarray(0, n))) + w('ball', Float32Array.from(ball));
const vOut = sim.ball.v, keIn = 0.5 * lab.ball.mass * speed * speed, keOut = 0.5 * lab.ball.mass * (vOut[0] ** 2 + vOut[1] ** 2 + vOut[2] ** 2);
const meta = {
  station: st.id, solver: TEAR_SOLVER, material, sheet: { w: 0.4, h: 0.4, spacing }, fps, frames, duration: +((frames - 1) / fps).toFixed(4), substeps,
  ballIn, ballOut: { t: +sim.t.toFixed(5), p: sim.ball.p.map(x => +x.toFixed(4)), v: vOut.map(x => +x.toFixed(3)), stopped: vOut[0] < 0.5 }, events: sim.events,
  points: n, startPoints: sim.sheet.P.length / 3, triangles: tris.length / 3, box: { min: mn, max: mx }, cuts: c.cuts, tearLengthMm: +(len * 1000).toFixed(0),
  checks: { energy: { ballIn: +keIn.toFixed(2), ballOut: +keOut.toFixed(2), holds: keOut <= keIn }, tearEnergy: { material: sim.material.energy, note: 'J/m of tear (twice a trouser or Elmendorf tear force; Daedala test/unit/cloth-tear.test.js checks it)' } },
  bytes, timing: { simSeconds: +((performance.now() - T0) / 1000).toFixed(1) },
};
writeFileSync(out + 'meta.json', JSON.stringify(meta));
console.log(`wrote ${out} (${(bytes / 1e6).toFixed(1)} MB) in ${meta.timing.simSeconds} s; ${frames} frames, ${n} points; tear ${meta.tearLengthMm} mm, ${c.cuts} cuts; ball ${speed} -> ${Math.hypot(...vOut).toFixed(1)} m/s`);
