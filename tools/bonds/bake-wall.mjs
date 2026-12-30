// BONDS: bake the brick wall station (web/src/bonds/wall-sim.js: Daedala's bond network on Rapier rigid bodies, the bonds'
// measured stiffness, 5 us substeps), recorded at 1,000 frames a second. Writes web/public/data/bonds/<out>/:
//   meta.json   { station, solver, material, fps, frames, duration, ballIn, ballOut, events, pieces, vertexCount, bytes,
//                 checks, timing, ... }
//   geo_pos f32x3, geo_nrm f32x3 (each vertex about its piece's centre, in the rest pose), geo_bb f32x4 (its distances to
//   its brick's box: below, above, left, right: the mortar), geo_fresh u8 (255 on a face a brick broke along), geo_joint u8
//   (255 on a face in a joint between bricks: mortar), geo_piece
//   u16 (its piece)
//   xf f32x7 [frame][piece] each piece's centre and rotation (x, y, z, w); ball f32x6 [frame] the ball's place and velocity
//   node --import ./tools/register.mjs tools/bonds/bake-wall.mjs [--ball-in file] [--speed m/s [--y m] [--z m]] [--seconds s] [--out name]
// --speed: the ball at the entry plane aimed at the station's impact point (or --y, --z) at that speed (a shot of one's own, not the
// chain's); without it the chain's ball (web/public/data/gauntlet/ball-in/wall.json), or the layout's nominal one.
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { ROOT } from '../daedala-dir.mjs';
import { lab, stationById } from '../../web/src/shared/lab.js';
import { createWallSim, WALL_SOLVER } from '../../web/src/bonds/wall-sim.js';
import { pieceTriangles, wallBounds } from '../../web/src/bonds/wall-build.js';
import { MASONRY, BRICK } from 'daedala/solvers/bonds';

const a = process.argv.slice(2), A = {};
for (let i = 0; i < a.length; i++) if (a[i].startsWith('--')) A[a[i].slice(2)] = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true;
const st = stationById('wall'), name = A.out ?? 'wall', out = ROOT + `web/public/data/bonds/${name}/`;
mkdirSync(out, { recursive: true });
let ballIn;
if (A.speed) {
  const s = +A.speed, p = [st.window.entry, A.y ? +A.y : st.impact[1], A.z ? +A.z : st.impact[2]], d = [st.impact[0] - p[0], 0, 0], tt = d[0] / s;
  // aimed so it falls onto the impact point: vy = g t / 2 over the flight to the wall's face
  ballIn = { t: 0, p, v: [s, lab.air.g * tt / 2, 0], speedOverride: s };
} else {
  const f = A['ball-in'] ?? ROOT + 'web/public/data/gauntlet/ball-in/wall.json';
  if (existsSync(f)) ballIn = JSON.parse(readFileSync(f, 'utf8'));
  else { const aim = lab.cannon.aim, s = st.nominal.speedIn, dx = st.window.entry - st.impact[0]; ballIn = { t: 0, p: [st.window.entry, st.impact[1] + aim[1] / aim[0] * dx, st.impact[2]], v: aim.map(c => c * s), nominal: true }; }
}
// where it will meet the wall's face (straight on, for the fine pieces' place)
const tFace = (st.centre[0] - 0.05 - ballIn.p[0]) / Math.max(ballIn.v[0], 1e-3);
const impact = [st.centre[0] - 0.05, ballIn.p[1] + ballIn.v[1] * tFace - lab.air.g * tFace * tFace / 2, ballIn.p[2] + ballIn.v[2] * tFace];
const R = await (async () => { const m = await import('@dimforge/rapier3d-simd-compat'); const r = m.default ?? m; await r.init(); return r; })();
const dt = 5e-6, fps = 1000, seconds = +(A.seconds ?? 0.6), per = Math.round(1 / fps / dt);
const T0 = performance.now();
const sim = createWallSim(R, st, { ballIn, ball: lab.ball, dt, impact });
const W = sim.wall, np = W.pieces.length;
// geometry
const bounds = wallBounds(W.pieces), tri = W.pieces.map(p => pieceTriangles(p, bounds)), V = tri.reduce((t, g) => t + g.position.length / 3, 0);
const gp = new Float32Array(V * 3), gn = new Float32Array(V * 3), gb = new Float32Array(V * 4), gu = new Float32Array(V * 2), gr = new Float32Array(V * 3), gt = new Float32Array(V * 3), gz = new Float32Array(V * 2), gf = new Uint8Array(V), gj = new Uint8Array(V), gi = new Uint16Array(V);
let o = 0; tri.forEach((g, k) => { const n = g.position.length / 3; gp.set(g.position, o * 3); gn.set(g.normal, o * 3); gb.set(g.bb, o * 4); gu.set(g.buv, o * 2); gr.set(g.rest, o * 3); gt.set(g.tan, o * 3); gz.set(g.fsz, o * 2); for (let i = 0; i < n; i++) { gf[o + i] = g.fresh[i] ? 255 : 0; gj[o + i] = g.joint[i] ? 255 : 0; gi[o + i] = k; } o += n; });
const frames = Math.round(seconds * fps) + 1, xf = new Float32Array(frames * np * 7), bt = new Float32Array(frames * 6);
const capture = f => {
  for (let k = 0; k < np; k++) { const { t, q } = sim.pose(k), j = (f * np + k) * 7; xf[j] = t.x; xf[j + 1] = t.y; xf[j + 2] = t.z; xf[j + 3] = q.x; xf[j + 4] = q.y; xf[j + 5] = q.z; xf[j + 6] = q.w; }
  const b = sim.ball(); bt.set([...b.p, ...b.v], f * 6);
};
const p0 = sim.totals();
capture(0);
for (let f = 1; f < frames; f++) { for (let s = 0; s < per; s++) sim.step(); capture(f); }
const ballOut = sim.settle(), tot = sim.totals(), simMs = performance.now() - T0;
const w = (n, arr) => { writeFileSync(out + n, Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength)); return arr.byteLength; };
let bytes = 0;
bytes += w('geo_pos', gp); bytes += w('geo_nrm', gn); bytes += w('geo_bb', gb); bytes += w('geo_fresh', gf); bytes += w('geo_joint', gj); bytes += w('geo_buv', gu); bytes += w('geo_rest', gr); bytes += w('geo_tan', gt); bytes += w('geo_fsz', gz); bytes += w('geo_piece', gi); bytes += w('xf', xf); bytes += w('ball', bt);
const counts = sim.net.counts, kinds = {}; for (const b of sim.net.list) kinds[b.kind] = (kinds[b.kind] ?? 0) + 1;
const brokenJoints = (counts.bed ?? 0) + (counts.head ?? 0) + (counts.footing ?? 0), brokenBrick = counts.brick ?? 0;
const vIn = Math.hypot(...ballIn.v), keIn = 0.5 * lab.ball.mass * vIn * vIn;
const meta = {
  station: st.id, geoVersion: 2, lengthAxis: 2, solver: WALL_SOLVER, material: 'clay brick in mortar', fps, frames, duration: +((frames - 1) / fps).toFixed(4),
  ballIn, ballOut, impact, events: sim.events, pieces: np, bricks: W.bricks, vertexCount: V, triangleCount: V / 3,
  pieceBrick: W.pieces.map(p => p.brick),
  wall: { length: W.length, height: W.height, thickness: W.thickness, brick: W.brickSize, joint: W.joint, courses: Math.round(W.height / 0.06) },
  bonds: { total: sim.net.list.length, byKind: kinds, broken: counts, cracked: sim.net.cracked },
  materials: { masonry: MASONRY, brick: { E: BRICK.E, tension: BRICK.tension, compression: BRICK.compression }, sources: ['Korswagen, Longo and Rots 2020, Engineering Structures 211:110365, Table 1', 'Licciardello and Esposito 2019, TU Delft, Material characterisation of replicated solid clay brick masonry, Table 16'] },
  momentum: { ballIn: ballIn.v.map(x => +(x * lab.ball.mass).toFixed(4)), ballOut: tot.ball.map(x => +x.toFixed(4)), pieces: tot.pieces.map(x => +x.toFixed(4)) },
  energy: { ballIn: +keIn.toFixed(2), ballOut: +tot.ballKE.toFixed(2), piecesKinetic: +tot.piecesKE.toFixed(3) },
  checks: {
    mortarBeforeBrick: { brokenJoints, brokenBrick, holds: brokenBrick <= brokenJoints, source: 'masonry fails at its joints: bond strength 0.16 MPa against the bricks\' 6.31 MPa (Korswagen et al. 2020; TU Delft 2019)' },
  },
  bytes, substep: dt, substepsPerFrame: per,
  timing: { simSeconds: +(simMs / 1000).toFixed(1), msPerSubstep: +(simMs / ((frames - 1) * per)).toFixed(4) },
};
writeFileSync(out + 'meta.json', JSON.stringify(meta, null, 1));
console.log(`wrote ${out} (${(bytes / 1e6).toFixed(1)} MB) in ${(simMs / 1000).toFixed(1)} s; ${np} pieces; bonds broken ${JSON.stringify(counts)}; ball out ${JSON.stringify(ballOut)}`);
sim.free();
