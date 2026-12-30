// SOLIDS' targets for the Gauntlet (browser-safe: the bakes and the page's live mode share them), each in its station's frame (metres about lab.json's centre; x along the line of fire).
// Sizes come from lab.json's target boxes; what is chosen here (shapes inside the boxes, grain, knots, cell sizes, how long
// the MPM phase runs) says why.
import { stationById } from '../shared/lab.js';

// shapes in the target frame
export const boxSdf = (h, c = [0, 0, 0]) => (x, y, z) => {
  const q = [Math.abs(x - c[0]) - h[0], Math.abs(y - c[1]) - h[1], Math.abs(z - c[2]) - h[2]];
  return Math.hypot(Math.max(q[0], 0), Math.max(q[1], 0), Math.max(q[2], 0)) + Math.min(Math.max(q[0], q[1], q[2]), 0);
};
// a station's stand and clamps in its target frame
export function standOf(st) {
  const C = st.centre, local = (c) => c.map((x, i) => x - C[i]);
  const held = (st.stand.clamps ?? []).map(cl => ({ centre: local(cl.centre), half: cl.size.map(s => s / 2) }));
  const supports = [];
  if (st.stand.kind === 'table') { const top = st.stand.top - C[1], s = st.stand.size ?? [0.3, 0.3]; supports.push({ centre: [0, top - 0.02, 0], half: [s[0] / 2, 0.02, s[1] / 2] }); }
  return { held, supports };
}


const half = st => st.target.size.map(s => s / 2), mid = st => st.target.min.map((m, c) => (m + st.target.max[c]) / 2);

function block(id, material, extra = {}) {
  const st = stationById(id), h = half(st), c = mid(st), { held, supports } = standOf(st);
  const sdf = boxSdf(h, c);
  return { id, material, inside: (x, y, z) => sdf(x, y, z) < 0, sdf, box: { min: c.map((v, i) => v - h[i]), max: c.map((v, i) => v + h[i]) }, held, supports, ...extra };
}

// The woods' frames are kept at 100,000 a second over their first half millisecond, then at 10,000 (EARLY). Kept at
// 100,000 a second, the oak's end grain dents 0.22 mm by 10 us (its first crack reaches a fracture face at 9.5 us) and
// 0.85 mm by 40 us before any of it erodes (from 50 us); its crater then erodes to 9 mm deep by 100 us and 11.6 mm by
// 140 us, fastest at 90-100 us (29 particles a microsecond) and under 3 a microsecond by 500 us. At 10,000 a second the
// dent and most of the crater fell inside the first kept frame. The tour's slowest motion shows 16.7 us a frame, so there
// each of its frames falls between kept frames 10 us apart. Each particle's break and erosion are timed to 10 us through
// the whole run (timeRate), and what erodes is drawn where it was until it went, the crater deepening as it erodes
// (erodeLayers: tools/solids/lib.mjs).
const EARLY = { fpsEarly: 100000, tEarly: 0.0005, timeRate: 100000, erodeLayers: true };
// (liveDx: the page's live mode's cells; liveSubs: the most substeps it runs a frame, about 11 ms of the GPU on a Mac mini,
// 0.10 ms a substep for the oak to 0.42 for the plate: tools/solids/live-check.mjs. The plate 3 mm, three through its
// thickness: at two the ball punched a hole and the rest stayed whole, 3 pieces instead of 17)
export const TARGETS = {
  // a concrete paver standing on its edge on a table, 30 mm thick, hit face-on. Cells 4 mm (7.5 across its thickness).
  // (a single shot at 35 m/s, chosen: a 30 mm paver only craters below about 25 m/s and breaks in pieces from 30)
  concrete: () => block('concrete', 'concrete', { shotSpeed: 35, dx: 0.004, liveDx: 0.005, liveSubs: 50, tMPM: 0.0025, fps: 20000, tRigid: 1.2 }),
  // ice: a slab 30 mm thick on a table. Cells 3.5 mm.
  ice: () => block('ice', 'ice', { dx: 0.0035, liveDx: 0.005, liveSubs: 70, tMPM: 0.0015, fps: 20000, tRigid: 1.2 }),
  // a clay brick (unfired, wet: a green brick) lying on a table, hit on its end. Clay's waves are slow (about 200 m/s), so
  // the MPM phase runs longer at a lower frame rate (still 5,000 a second).
  // (a single shot at 15 m/s, chosen: a deep crater that shows the clay's flow; from about 20 m/s the ball tears through
  // and the brick parts in two)
  brick: () => block('brick', 'clay', { shotSpeed: 15, dx: 0.004, liveDx: 0.006, liveSubs: 40, tMPM: 0.008, fps: 5000, tRigid: 1.0, reach: 0.08 }),
  // a heavy porcelain plate (a restaurant's) standing in a clamp on a post: 270 mm across, 9 mm thick (chosen: thinner plates
  // need finer cells than the GPU's buffers hold to bend right: with fewer than about five cells through its thickness the
  // plate's bending stress is smeared and the ball only punches a hole), its well flat and its rim rising toward the cannon
  // (inside lab.json's 25 x 270 x 270 mm box). Cells 2 mm.
  plate: () => {
    const st = stationById('plate'), { held, supports } = standOf(st), Rr = 0.135, t = +(globalThis.process?.env?.PLATE_T ?? 0.009);
    const mid = r => (r < 0.085 ? 0.008 : 0.008 - 0.016 * (0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, (r - 0.085) / 0.05))));
    const sdf = (x, y, z) => { const r = Math.hypot(y, z); return Math.max(Math.abs(x - mid(r)) - t / 2, r - Rr); };
    return { id: 'plate', material: 'ceramic', inside: (x, y, z) => sdf(x, y, z) < 0, sdf, box: { min: [-0.0125, -Rr, -Rr], max: [0.0125, Rr, Rr] }, held, supports, dx: 0.002, liveDx: 0.003, liveSubs: 26, tMPM: 0.0015, fps: 20000, tRigid: 1.2 };
  },
  // a pine board 19 mm thick standing between clamps at its top and bottom, hit on its face: grain vertical (along the
  // board) with a slope of 1:30 (chosen: a straight-grained board) and a knot through its thickness above the impact point
  // and to one side (chosen: so the split the ball starts meets it). Cells 3.2 mm.
  'wood-side': () => block('wood-side', 'pine', {
    dx: 0.0032, liveDx: 0.0064, liveSubs: 100, tMPM: 0.004, fps: 10000, ...EARLY, tRigid: 1.2, reach: 0.08,
    grain: { axis: [0, 1, 0], slope: Math.atan(1 / 30), tilt: [0, 0, 1], knots: [{ center: [0, 0.075, 0.018], axis: [1, 0, 0], r: 0.011 }] }, grainAxis: [0, 1, 0],
  }),
  // an oak board held in a vise at its far end, hit on its end grain. Grain along the board, slope 1:40 (chosen). Cells 2.5 mm.
  'wood-end': () => block('wood-end', 'oak', {
    dx: 0.0025, liveDx: 0.005, liveSubs: 100, tMPM: 0.003, fps: 10000, ...EARLY, tRigid: 1.2, reach: 0.06,
    grain: { axis: [1, 0, 0], slope: Math.atan(1 / 40), tilt: [0, 1, 0] }, grainAxis: [1, 0, 0],
  }),
};
