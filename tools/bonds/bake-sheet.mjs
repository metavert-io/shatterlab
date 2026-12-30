// BONDS: bake the sheet metal station (web/src/bonds/sheet-build.js: Daedala's thin-shell solver, 6 mm triangles, its own
// stable step) at 10,000 frames a second while the ball is on it, 1,000 after. Writes web/public/data/bonds/<out>/:
//   meta.json  { station, solver, material, fps, frames, times, duration, ballIn, ballOut, events, points, tris, checks, ... }
//   positions i16x3 [frame][point] quantised in meta.box; tris u32x3 (the final triangles: points a tear makes later sit
//   where they came from until they part); plastic f32 [triangle] at the end; ball f32x6 [frame]
//   node --import ./tools/register.mjs tools/bonds/bake-sheet.mjs [--ball-in file] [--speed m/s] [--edge m] [--material aluminium|steel] [--out name]
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { ROOT } from '../daedala-dir.mjs';
import { lab, stationById } from '../../web/src/shared/lab.js';
import { createSheetSim, SHEET_SOLVER, sheetMaterial } from '../../web/src/bonds/sheet-build.js';
import { recordShell } from 'daedala/solvers/shell';

const a = process.argv.slice(2), A = {};
for (let i = 0; i < a.length; i++) if (a[i].startsWith('--')) A[a[i].slice(2)] = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true;
const st = stationById('sheet'), name = A.out ?? 'sheet', out = ROOT + `web/public/data/bonds/${name}/`;
mkdirSync(out, { recursive: true });
let ballIn;
if (A.speed) { const s = +A.speed; ballIn = { t: 0, p: [st.window.entry, st.impact[1], st.impact[2]], v: [s, lab.air.g * (st.impact[0] - st.window.entry) / s / 2, 0], speedOverride: s }; }
else {
  const f = A['ball-in'] ?? ROOT + 'web/public/data/gauntlet/ball-in/sheet.json';
  if (existsSync(f)) ballIn = JSON.parse(readFileSync(f, 'utf8'));
  else { const aim = lab.cannon.aim, s = st.nominal.speedIn, dx = st.window.entry - st.impact[0]; ballIn = { t: 0, p: [st.window.entry, st.impact[1] + aim[1] / aim[0] * dx, st.impact[2]], v: aim.map(c => c * s), nominal: true }; }
}
const T0 = performance.now(), edge = +(A.edge ?? 0.006), r = lab.ball.diameter / 2;
// the ball's free flight to 3 mm short of the sheet (gravity; drag over 0.3 m is under a tenth of a per cent), then the shell
const plane = st.centre[0] - r - 1e-3, tReach = Math.max(0, (plane - 0.003 - ballIn.p[0]) / ballIn.v[0]);
const pFly = [ballIn.p[0] + ballIn.v[0] * tReach, ballIn.p[1] + ballIn.v[1] * tReach - lab.air.g * tReach * tReach / 2, ballIn.p[2] + ballIn.v[2] * tReach], vFly = [ballIn.v[0], ballIn.v[1] - lab.air.g * tReach, ballIn.v[2]];
const kind = A.material ?? 'aluminium', MAT = sheetMaterial(kind);
const sim = createSheetSim(st, { ballIn: { p: pFly, v: vFly }, ball: lab.ball, edge, material: kind }), s = sim.shell, B = s.spheres[0], arr = a => Array.from(a, x => +(+x).toFixed(5));
const rec = recordShell(s), times = [], ball = [], events = [];
const e0 = s.energy(), ke0 = 0.5 * lab.ball.mass * Math.hypot(...ballIn.v) ** 2;
let t = 0, ballOut = null, hit = false, torn = 0, maxDent = 0;
const capture = () => { rec.capture(); times.push(+t.toFixed(7)); ball.push(...B.center, ...B.velocity); };
t = tReach; capture();
const tEnd = t + +(A.seconds ?? 0.03);
while (t < tEnd - 1e-9) {
  const near = Math.abs(B.center[0] - st.centre[0]) < 0.08, dtF = near || t < tReach + 0.01 ? 1e-4 : 1e-3;
  const vBefore = B.velocity.slice();
  s.step(dtF); t += dtF; capture();
  if (!hit && Math.hypot(B.velocity[0] - vBefore[0], B.velocity[1] - vBefore[1], B.velocity[2] - vBefore[2]) > 0.2) { hit = true; events.push({ t: +t.toFixed(6), kind: 'hit', p: arr(B.center), speed: +Math.hypot(...vBefore).toFixed(2), energy: +(0.5 * lab.ball.mass * Math.hypot(...vBefore) ** 2).toFixed(2), mass: lab.ball.mass, size: lab.ball.diameter, material: 'aluminium' }); }
  if (hit && s.torn > torn) { events.push({ t: +t.toFixed(6), kind: 'tear', p: arr(B.center), speed: +Math.hypot(...B.velocity).toFixed(2), energy: 0, mass: 0, size: 0, count: s.torn - torn, material: 'aluminium' }); torn = s.torn; }
  if (!ballOut && B.center[0] > st.window.exit) ballOut = { t: +t.toFixed(6), p: arr(B.center), v: arr(B.velocity) };
}
if (!ballOut) ballOut = { stopped: B.velocity[0] <= 0.5, t: +t.toFixed(6), p: arr(B.center), v: arr(B.velocity) };
// the dent: the furthest any point has moved from the sheet's plane at the end
const n0 = sim.points;
for (let i = 0; i < s.count(); i++) maxDent = Math.max(maxDent, Math.abs(s.P[i * 3] - st.centre[0]));
if (hit) events.push({ t: events[0].t + 0.0005, kind: s.torn ? 'tear' : 'dent', p: arr(B.center), speed: 0, energy: +s.energy().plastic.toFixed(2), mass: 0, size: +maxDent.toFixed(4), material: 'aluminium' });
const res = rec.finish(), F = res.frames, NP = res.points;
const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
for (let i = 0; i < res.positions.length; i += 3) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], res.positions[i + c]); mx[c] = Math.max(mx[c], res.positions[i + c]); }
const q = new Int16Array(res.positions.length);
for (let i = 0; i < q.length; i++) { const c = i % 3; q[i] = Math.round(((res.positions[i] - mn[c]) / Math.max(mx[c] - mn[c], 1e-9)) * 65534 - 32767); }
const w = (n, arr) => { writeFileSync(out + n, Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength)); return arr.byteLength; };
let bytes = w('positions', q) + w('tris', Uint32Array.from(res.tris)) + w('ball', Float32Array.from(ball));
const e = s.energy(), keOut = 0.5 * lab.ball.mass * Math.hypot(...B.velocity) ** 2;
const meta = {
  station: st.id, solver: SHEET_SOLVER, material: `${MAT.name}, ${MAT.thickness * 1e3} mm`, held: kind === 'steel' ? 'all round its edge' : 'at its corners', fps: 10000, frames: F, times, duration: times[times.length - 1],
  ballIn, ballOut, events, points: NP, startPoints: n0, triangles: res.tris.length / 3, box: { min: mn, max: mx }, edge, torn: s.torn,
  dent: { maxMm: +(maxDent * 1000).toFixed(2), plasticJ: +e.plastic.toFixed(2), impactJ: +ke0.toFixed(2), ballOutJ: +keOut.toFixed(2),
    // Shi et al. (Thin-Walled Structures; their eq. 5): a dent's depth from the plastic work that made it, w0 = sqrt(4 E_p / (pi sigma_y t))
    shiMm: +(1000 * Math.sqrt(4 * e.plastic / (Math.PI * MAT.yield * MAT.thickness))).toFixed(2) },
  momentum: { ball: B.velocity.map(x => +(x * lab.ball.mass).toFixed(4)), sheet: s.momentum().map(x => +x.toFixed(4)) },
  checks: { energyNotMade: { holds: e.plastic + e.elastic + e.kinetic <= ke0 * 1.01, ballIn: +ke0.toFixed(2), plastic: +e.plastic.toFixed(2), elastic: +e.elastic.toFixed(2), kinetic: +e.kinetic.toFixed(2), ballOut: +keOut.toFixed(2), note: 'kinetic is the ball\'s and the sheet\'s' } },
  bytes, timing: { simSeconds: +((performance.now() - T0) / 1000).toFixed(1) },
};
writeFileSync(out + 'meta.json', JSON.stringify(meta));
console.log(`wrote ${out} (${(bytes / 1e6).toFixed(1)} MB) in ${meta.timing.simSeconds} s; ${F} frames, ${NP} points; dent ${meta.dent.maxMm} mm, torn ${s.torn}; ball out ${JSON.stringify(ballOut)}`);
