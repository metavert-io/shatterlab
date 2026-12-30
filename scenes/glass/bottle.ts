// The burst test, a bottle of water, checked against what is measured:
//  - it bursts at the pressure whose hoop stress p r / t is the glass's strength (40 MPa, chosen within the 28-69 MPa of
//    container glass): 3.8 MPa, within the 2.8-4.0 MPa at which refillable bottles of its size burst (Mueller-Simon and
//    Barklage-Hilgefort, Glastech. Ber. 62, 1989);
//  - its crack forks first at the mirror radius (A_b / sigma)^2 (Quinn, NIST SP 960-16e2, 2016, section 7.3), no tip faster
//    than the terminal crack speed (1,510 m/s);
//  - its pieces weigh what the bottle did; the water leaves at Joukowsky's u = p / (rho c); the energy it holds at the burst
//    (the water's p^2 V / 2K and the wall's strain energy) is the work the pump did on it;
//  - the test is ISO 7458's Method B: the pressure raised at 10 +- 2 bar/s; the jaws' clamp at the burst (ASME VIII-1
//    Appendix 2's for the gasket) is far under the least top load at which such bottles broke (9.96 kN: Maachi, TU Delft
//    MSc thesis, 2022, Table 4: 56 longneck beer bottles);
//  - (from the bake, when it is there) the liquid solver keeps all its water in the tray, and the column, free of its bottle,
//    has slumped within 0.3 s (a 0.25 m column falls in (2 h / g)^1/2 = 0.23 s);
//  - the head (web/src/glass/head.js, tools/glass/bottle-run.mjs): nothing of the bottle or its pieces is ever inside the
//    head's steel or its gasket, at any kept frame or any 1/4000 s, as run here and as the bake kept it; the gasket is on
//    the finish's top (within 0.1 mm) from the seat to the end; the water never passes the seal: none in the head, none in
//    the head's cup outside the bore, the spray's paths clear of it (the bake's caches, when they are there);
//  - the pieces are never inside one another by more than 0.3 mm (their glass as the page draws it) from 10 ms after the
//    burst, nor by more than 0.6 mm before it, as run here and as the bake kept them; none is inside the soft box behind
//    the frame (STAGE's set.js: its panel, housing and stands); 2-3 ms after the burst they still have 80 % of the kinetic
//    energy they were let go with.
//   npm test   (or: node --import ./tools/register.mjs tools/scene-checks.mjs scenes/glass/bottle.ts)
import { graph } from 'daedala';
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { decodePoints } from 'daedala/cache/format';
import { bottleSetup, bottleShards, readTracks, pieceOverlaps, headChecks, boxClearance, softboxBoxes, wallEnergy } from '../../tools/glass/bottle-run.mjs';
import { headAt, pressureAt, insideHead } from '../../web/src/glass/head.js';
import { loadRapier } from '../../web/src/glass/run.js';
import { bottleShape, burstPressure, bottleFracture, bottlePieces, burstKinematics, WATER } from 'daedala/solvers/glass-bottle';
import { SODA_LIME } from 'daedala/solvers/glass-cracks';

const keep = ({ params, detail }: any) => { detail.bottle = params.r; return { P: [0, 0, 0] }; };

// ---- the test: the pieces run here as the bake runs them, and the bake's own kept frames when they are there
const LAB = JSON.parse(readFileSync(new URL('../../web/src/shared/lab.json', import.meta.url), 'utf8')), ST = LAB.stations.find((s: any) => s.id === 'bottle');
const B: any = bottleSetup({ at: [ST.centre[0], 0, ST.centre[2]], table: ST.centre[1] }), HD = B.head, SECONDS = 1.0;
const studio = { min: [LAB.studio.floor.min[0], -0.05, LAB.studio.floor.min[2]], max: [LAB.studio.floor.max[0], LAB.studio.ceiling ?? 6.5, LAB.studio.floor.max[2]] };
const RUN: any = bottleShards(await loadRapier(), B, { seconds: SECONDS, floor: 0, studio });
const BOXES = softboxBoxes(B.base);
const runChecks = (frameTimes: number[], tracks: any[], died: any[]) => ({ head: headChecks(B, frameTimes, tracks, died), overlap: pieceOverlaps(B, frameTimes, tracks, died), box: boxClearance(B, frameTimes, tracks, died, BOXES), energy: wallEnergy(B, frameTimes, tracks) });
const RUNC = runChecks(RUN.frameTimes, RUN.tracks, [...RUN.died].map(x => (x === Infinity ? undefined : x)));
const DATA = fileURLToPath(new URL('../../web/public/data/glass/bottle/', import.meta.url));
const BAKED = existsSync(DATA + 'tracks.bin') && existsSync(DATA + 'meta.json') ? (() => { const M = JSON.parse(readFileSync(DATA + 'meta.json', 'utf8')), T = readTracks(DATA), died: any[] = []; for (const [i, t] of M.died ?? []) died[i] = t; return runChecks(T.frameTimes, T.tracks, died); })() : null;
// the water against the head (the bake's caches): how far any particle is inside the head's steel or gasket, how far any in
// the head's cup (from its carrier up to the gasket) is outside the bore; how far the spray's paths (no drag: they fly
// farthest) come into the head
function waterChecks() {
  if (!existsSync(DATA + 'water/cache.json') || !existsSync(DATA + 'meta.json')) return null;
  const M = JSON.parse(readFileSync(DATA + 'meta.json', 'utf8')); if (M.tHit === undefined) return { old: 1, inHead: 1, outOfBore: 1, spray: 1, frames: 0 };
  const C = JSON.parse(readFileSync(DATA + 'water/cache.json', 'utf8')), chunks: any = {}, S = HD.shape, [X, Z] = HD.axis;
  let inHead = -Infinity, outOfBore = -Infinity;
  for (let f = 0; f < C.frameIndex.length; f++) {
    const fi = C.frameIndex[f], c = C.chunks[fi.chunk]; chunks[c.file] ??= gunzipSync(readFileSync(DATA + 'water/' + c.file));
    const { count, P: W } = decodePoints(chunks[c.file].subarray(fi.offset, fi.offset + fi.bytes), C.box, C.attributes, C.velocity);
    const t = M.tHit + f / C.fps, h = headAt(HD, t), y0 = h.y - S.carrier.bottom, y1 = h.y - h.gasket;
    for (let i = 0; i < count; i++) {
      const p = [W[i * 3], W[i * 3 + 1], W[i * 3 + 2]], r = Math.hypot(p[0] - X, p[2] - Z); if (r > S.R + 0.01) continue;
      inHead = Math.max(inHead, insideHead(HD, t, p));
      if (p[1] >= y0 && p[1] <= y1 && r < S.skirt.rIn) outOfBore = Math.max(outOfBore, r - B.S.ri);
    }
  }
  let spray = -Infinity; const SP = readFileSync(DATA + 'spray.bin'), S8 = new Float32Array(SP.buffer, SP.byteOffset, SP.byteLength / 4);
  for (let j = 0; j < S8.length; j += 8) for (let k = 0; k <= 300; k++) { const s = k / 1000, t = S8[j + 6] + s; spray = Math.max(spray, insideHead(HD, t, [S8[j] + S8[j + 3] * s, S8[j + 1] + S8[j + 4] * s - 4.905 * s * s, S8[j + 2] + S8[j + 5] * s])); }
  return { old: 0, inHead, outOfBore, spray, frames: C.frameIndex.length };
}
const WATER_P = waterChecks();

export default graph('bottle', g => {
  const S = bottleShape(), p = burstPressure({ strength: S.strength, R: S.R, wall: S.wall });
  const fr = bottleFracture({ shape: S, seed: 5 }), pieces = bottlePieces(fr, S, { centre: [0, 0.75, 0] }), K = burstKinematics(S);
  const rb = (SODA_LIME.KB / S.strength) ** 2, work = p * p * S.volume / 2 * (1 / WATER.K + (2.5 - 2 * SODA_LIME.nu) * S.Rm / (SODA_LIME.E * S.wall));
  const n = g.generate('burst', { code: keep, params: { r: { p, hoop: p * (S.R - S.wall / 2) / S.wall, fork: fr.stats.firstFork.at, rb, vMax: fr.stats.vMax, pieces: pieces.length, mass: pieces.reduce((a, q) => a + q.mass, 0), glassMass: S.glassMass, uJ: K.uJ, joukowsky: p / (WATER.rho * WATER.c), stored: K.Ewater + K.Eglass, work } } });
  g.assert('burst_pressure', n, { expect: ['detail.bottle.p >= 2.8e6', 'detail.bottle.p <= 4.0e6', 'within(detail.bottle.hoop, 40e6, 1)'], values: ['detail.bottle.p'] });
  g.assert('first_fork_at_the_mirror', n, { expect: ['detail.bottle.fork >= detail.bottle.rb', 'detail.bottle.fork <= detail.bottle.rb + 0.0057'], values: ['detail.bottle.fork', 'detail.bottle.rb'] });
  g.assert('crack_speed', n, { expect: ['detail.bottle.vMax <= 1510'], values: ['detail.bottle.vMax'] });
  g.assert('pieces_weigh_the_bottle', n, { expect: ['abs(detail.bottle.mass - detail.bottle.glassMass) < 0.05 * detail.bottle.glassMass'], values: ['detail.bottle.mass', 'detail.bottle.pieces'] });
  g.assert('water_at_joukowsky', n, { expect: ['within(detail.bottle.uJ, detail.bottle.joukowsky, 1e-9)'], values: ['detail.bottle.uJ'] });
  g.assert('stored_energy_is_the_pumps_work', n, { expect: ['abs(detail.bottle.stored - detail.bottle.work) < 0.03 * detail.bottle.work'], values: ['detail.bottle.stored', 'detail.bottle.work'] });
  const metaFile = new URL('../../web/public/data/glass/bottle/meta.json', import.meta.url);
  if (existsSync(metaFile)) {
    const c = JSON.parse(readFileSync(metaFile, 'utf8')).checks;
    const w = g.generate('water', { code: keep, params: { r: { kept: c.waterKeptAt01, slumped: c.slumpedAt03, laid: c.particleVolume / c.volume } } });
    g.assert('water_kept', w, { expect: ['detail.bottle.kept == 1', 'detail.bottle.laid > 0.85'], values: ['detail.bottle.kept', 'detail.bottle.laid'] });
    g.assert('column_slumped_within_300_ms', w, { expect: ['detail.bottle.slumped < 0.05'], values: ['detail.bottle.slumped'] });
  }
  // the test as ISO 7458 Method B has it: the rate within 10 +- 2 bar/s, the gauge at the burst pressure as the wall goes
  const tn = g.generate('test', { code: keep, params: { r: { rate: HD.rate, atBurst: pressureAt(HD, HD.tHit - 1e-9), p: HD.pBurst, clamp: HD.clamp.force, leastTopLoad: 9960 } } });
  g.assert('pressure_raised_as_iso_7458_has_it', tn, { expect: ['detail.bottle.rate >= 0.8e6', 'detail.bottle.rate <= 1.2e6', 'abs(detail.bottle.atBurst - detail.bottle.p) < 1'], values: ['detail.bottle.rate', 'detail.bottle.atBurst'] });
  g.assert('clamp_far_under_a_crushing_load', tn, { expect: ['detail.bottle.clamp < detail.bottle.leastTopLoad / 3'], values: ['detail.bottle.clamp'] });
  // the head: nothing in it (10 micrometres), the gasket on the finish (0.1 mm: the lift is carried exactly), as run and as baked
  const R0 = RUNC, R1 = BAKED;
  const hn = g.generate('head', { code: keep, params: { r: { into: R0.head.into, gap: R0.head.gap, off: R0.head.off, baked: R1 ? 1 : 0, bakedInto: R1?.head.into ?? null, bakedGap: R1?.head.gap ?? null, bakedOff: R1?.head.off ?? null, times: R0.head.times } } });
  g.assert('nothing_inside_the_head', hn, { expect: ['detail.bottle.into <= 1e-5', 'detail.bottle.baked == 0 || detail.bottle.bakedInto <= 1e-5'], values: ['detail.bottle.into', 'detail.bottle.bakedInto', 'detail.bottle.times'] });
  g.assert('head_seated_on_the_finish_through_the_hold', hn, { expect: ['detail.bottle.gap <= 1e-4', 'detail.bottle.off <= 1e-4', 'detail.bottle.baked == 0 || detail.bottle.bakedGap <= 1e-4', 'detail.bottle.baked == 0 || detail.bottle.bakedOff <= 1e-4'], values: ['detail.bottle.gap', 'detail.bottle.bakedGap'] });
  if (WATER_P) {
    const wn = g.generate('water_and_head', { code: keep, params: { r: WATER_P } });
    g.assert('water_never_through_the_head_or_the_seal', wn, { expect: ['detail.bottle.old == 0', 'detail.bottle.inHead < 0', 'detail.bottle.outOfBore < 0', 'detail.bottle.spray < 0'], values: ['detail.bottle.inHead', 'detail.bottle.outOfBore', 'detail.bottle.spray', 'detail.bottle.frames'] });
  }
  // the pieces against one another, their drawn glass: from 10 ms after the burst no more than 0.3 mm into another (Rapier's
  // 0.1 mm and the hulls round the drawn glass); in the first 10 ms, as the pieces that shared a crack push apart, 0.6 mm
  // (chosen bounds: the hulls of the wall's twisted crack faces stand up to 0.2 mm past the drawn glass, so two pieces
  // that shared one start inside each other's hulls)
  const ov = (o: any) => ({ early: o.early.worst, earlyOver: o.early.over, late: o.late.worst, lateOver: o.late.over });
  const on = g.generate('pieces', { code: keep, params: { r: { ...ov(R0.overlap), baked: R1 ? 1 : 0, baked_: R1 ? ov(R1.overlap) : null, bakedEarly: R1?.overlap.early.worst ?? null, bakedLate: R1?.overlap.late.worst ?? null } } });
  g.assert('pieces_never_inside_each_other', on, { expect: ['detail.bottle.late <= 3e-4', 'detail.bottle.early <= 6e-4', 'detail.bottle.baked == 0 || detail.bottle.bakedLate <= 3e-4', 'detail.bottle.baked == 0 || detail.bottle.bakedEarly <= 6e-4'], values: ['detail.bottle.early', 'detail.bottle.earlyOver', 'detail.bottle.late', 'detail.bottle.lateOver', 'detail.bottle.bakedEarly', 'detail.bottle.bakedLate'] });
  // the soft box behind the frame, its housing and stands (colliders in the run): no drawn glass more than 0.3 mm inside
  const sb = g.generate('softbox', { code: keep, params: { r: { clear: R0.box.clear, into: Number.isFinite(R0.box.into) ? R0.box.into : -1, baked: R1 ? 1 : 0, bakedClear: R1?.box.clear ?? null, bakedInto: R1 ? (Number.isFinite(R1.box.into) ? R1.box.into : -1) : null } } });
  g.assert('nothing_inside_the_softbox', sb, { expect: ['detail.bottle.into <= 3e-4', 'detail.bottle.baked == 0 || detail.bottle.bakedInto <= 3e-4'], values: ['detail.bottle.clear', 'detail.bottle.into', 'detail.bottle.bakedClear', 'detail.bottle.bakedInto'] });
  // the pieces fly with the burst's energy: 2-3 ms after it they still have 80 % of the kinetic energy they were let go with
  // (chosen bound; what they lose is where the pieces that wrap most of the way round strike their neighbours)
  const en = g.generate('energy', { code: keep, params: { r: { kept: R0.energy.share, baked: R1 ? 1 : 0, bakedKept: R1?.energy.share ?? null, launch: R0.energy.launch } } });
  g.assert('pieces_fly_with_the_bursts_energy', en, { expect: ['detail.bottle.kept >= 0.8', 'detail.bottle.baked == 0 || detail.bottle.bakedKept >= 0.8'], values: ['detail.bottle.kept', 'detail.bottle.bakedKept', 'detail.bottle.launch'] });
  g.output(n);
});
