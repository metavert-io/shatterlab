// BONDS: bake the reinforced concrete beam struck by a drop weight (web/src/bonds/beam-sim.js: Daedala's rcBeam on Rapier,
// 2 us substeps), recorded at 1,000 frames a second. A single shot (or the finale's): placed at lab.json's 'beam' station
// if there is one, else at a spot of our own beside the line. Writes web/public/data/bonds/<out>/:
//   meta.json   { station, solver, material, fps, frames, duration, events, pieces, kinds, supports, weight, checks, timing }
//   geo_pos f32x3, geo_nrm f32x3 (about each piece's centre, at rest), geo_fresh u8 (255 on a face cut through the concrete),
//   geo_kind u8 (0 concrete, 1 steel), geo_piece u16; xf f32x7 [frame][piece] centre and rotation (x, y, z, w);
//   weight f32x6 [frame] the drop weight's place and velocity
//   node --import ./tools/register.mjs tools/bonds/bake-beam.mjs [--mass kg] [--speed m/s] [--seconds s] [--out name]
import { mkdirSync, writeFileSync } from 'node:fs';
import { ROOT } from '../daedala-dir.mjs';
import { lab } from '../../web/src/shared/lab.js';
import { createBeamSim, BEAM_SOLVER } from '../../web/src/bonds/beam-sim.js';
import { CONCRETE, REBAR } from 'daedala/solvers/bonds';

const a = process.argv.slice(2), A = {};
for (let i = 0; i < a.length; i++) if (a[i].startsWith('--')) A[a[i].slice(2)] = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true;
export const BEAM_STATION = lab.stations.find(s => s.id === 'beam') ?? { id: 'beam', role: 'BONDS', centre: [11.6, 0.42, 1.2] };
const st = BEAM_STATION, name = A.out ?? 'beam', out = ROOT + `web/public/data/bonds/${name}/`;
mkdirSync(out, { recursive: true });
const R = await (async () => { const m = await import('@dimforge/rapier3d-simd-compat'); const r = m.default ?? m; await r.init(); return r; })();
// (8 m/s, chosen: how much the bars yield scatters from one speed to the next, and at 8 every neighbour bends them well
// past the check: strain 0.012 to 0.023 from 7.8 to 8.5 m/s; between 5.5 and 7.1 it is 0.0005 to 0.015, either side of it)
const dt = 2e-6, fps = 1000, seconds = +(A.seconds ?? 0.3), per = Math.round(1 / fps / dt), mass = +(A.mass ?? 20), speed = +(A.speed ?? 8);
const T0 = performance.now();
const sim = createBeamSim(R, st, { dt, mass, speed });
const B = sim.beam, np = B.pieces.length;
// geometry: each piece's faces as triangles about its centre
const P = [], N = [], F = [], K = [], I = [];
B.pieces.forEach((p, k) => { for (const f of p.faces) for (let i = 1; i + 1 < f.pts.length; i++) for (const q of [f.pts[0], f.pts[i], f.pts[i + 1]]) { P.push(...q); N.push(...f.n); F.push(f.inside ? 255 : 0); K.push(p.kind === 'bar' ? 1 : 0); I.push(k); } });
const V = I.length, frames = Math.round(seconds * fps) + 1, xf = new Float32Array(frames * np * 7), wt = new Float32Array(frames * 6);
const capture = f => {
  for (let k = 0; k < np; k++) { const { t, q } = sim.pose(k), j = (f * np + k) * 7; xf[j] = t.x; xf[j + 1] = t.y; xf[j + 2] = t.z; xf[j + 3] = q.x; xf[j + 4] = q.y; xf[j + 5] = q.z; xf[j + 6] = q.w; }
  const h = sim.hammer(); wt.set([...h.p, ...h.v], f * 6);
};
capture(0);
for (let f = 1; f < frames; f++) { for (let s = 0; s < per; s++) sim.step(); capture(f); }
const simMs = performance.now() - T0;
// what it did: concrete knocked free (no bond left), the cover split off the bars, the bars' yielding and their sag left
const alive = new Map(); sim.net.list.forEach(b => { if (b.alive) for (const k of [b.a, b.b]) alive.set(k, (alive.get(k) ?? 0) + 1); });
let spalled = 0; for (let k = 0; k < B.concrete; k++) if (!alive.get(k)) spalled++;
const bars = sim.net.list.filter(b => b.kind === 'bar'), slips = sim.net.list.filter(b => b.kind === 'slip');
const sag = B.bars.map(list => { const y = k => sim.pose(k).t.y, ends = (y(list[0]) + y(list[list.length - 1])) / 2, mid = (y(list[4]) + y(list[5])) / 2; return +((ends - mid) * 1000).toFixed(1); });
const w = (n, arr) => { writeFileSync(out + n, Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength)); return arr.byteLength; };
let bytes = 0;
bytes += w('geo_pos', Float32Array.from(P)); bytes += w('geo_nrm', Float32Array.from(N)); bytes += w('geo_fresh', Uint8Array.from(F)); bytes += w('geo_kind', Uint8Array.from(K)); bytes += w('geo_piece', Uint16Array.from(I)); bytes += w('xf', xf); bytes += w('weight', wt);
const meta = {
  station: st.id, solver: BEAM_SOLVER, material: 'C30/37 concrete, two 12 mm B500B bars', fps, frames, duration: +((frames - 1) / fps).toFixed(4),
  events: sim.events, pieces: np, concretePieces: B.concrete, bars: B.bars, vertexCount: V, beam: { size: [1, 0.12, 0.12], centre: st.centre, span: 0.8 },
  supports: sim.supportsWorld(), weight: { mass, speed, radius: +sim.r.toFixed(4), energy: 0.5 * mass * speed * speed },
  materials: { concrete: { fck: CONCRETE.compression, fctm: CONCRETE.tension, E: CONCRETE.E, fractureEnergy: +B.fractureEnergy.toFixed(1), source: 'EN 1992-1-1 Table 3.1; fib Model Code 2010 5.1.5.2' }, steel: { fy: REBAR.yield, E: REBAR.E, bond: REBAR.slip, source: 'EN 10080 / EN 1992-1-1 Annex C; fib Model Code 2010 Table 6.1-1' } },
  checks: {
    spalls: { concreteKnockedFree: spalled, coverSplit: slips.filter(b => !b.alive).length, holds: spalled > 0 },
    barsBend: { maxPlasticStrain: +Math.max(...bars.map(b => b.steel.plastic)).toFixed(4), residualSagMm: sag, ruptured: bars.filter(b => !b.alive).length, holds: bars.some(b => b.steel.plastic > 0.002) && bars.every(b => b.alive) },
    broken: sim.net.counts,
  },
  bytes, substep: dt, timing: { simSeconds: +(simMs / 1000).toFixed(1), msPerSubstep: +(simMs / ((frames - 1) * per)).toFixed(4) },
};
writeFileSync(out + 'meta.json', JSON.stringify(meta, null, 1));
console.log(`wrote ${out} (${(bytes / 1e6).toFixed(1)} MB) in ${meta.timing.simSeconds} s; ${np} pieces; ${JSON.stringify(meta.checks)}`);
sim.free();
