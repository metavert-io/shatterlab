// BONDS: the finale's wide shot: a wrecking ball through a brick wall. A free-standing single leaf of clay bricks (2.2 x 1.5
// m: 10 bricks by 25 courses, 210 x 100 x 50 mm, 10 mm joints, on a footing; the bricks within 45 cm of the impact cut
// into Voronoi pieces, the rest in halves), Daedala's bond network on Rapier with the masonry's measured strengths and
// stiffness (Korswagen, Longo and Rots 2020; TU Delft 2019) at 10 us substeps, struck at mid-height by a 300 kg steel
// wrecking ball on a 4 m line, swinging in at 5 m/s at the bottom of its arc (3.75 kJ, 1,500 N s: a demolition ball's
// blow is several tonnes at 5-10 m/s; chosen smaller so a section comes down rather than the whole wall). Frames at
// 1,000 a second for the first 0.25 s after the blow, 200 a second after, to 1.6 s. Placed at lab.json's 'wreck' station
// if there is one, else beside the line; the wall along x, the ball swinging in from behind it (-z), so the bricks come
// down toward the camera side. The run is done about the wall's own origin (Rapier's positions are float32).
// Writes web/public/data/bonds/<out>/ in the wall station's format (web/src/bonds/wall.js plays it) plus: times f32
// [frame] (s), meta.wrecking { radius, pivot, length } and the ball's track in 'ball' (f32x6 [frame]).
//   node --import ./tools/register.mjs tools/bonds/bake-wreck.mjs [--mass kg] [--speed m/s] [--seconds s] [--out name]
import { mkdirSync, writeFileSync } from 'node:fs';
import { ROOT } from '../daedala-dir.mjs';
import { lab } from '../../web/src/shared/lab.js';
import { pieceTriangles, wallBounds } from '../../web/src/bonds/wall-build.js';
import { createRigidWorld } from 'daedala/solvers/rigid';
import { brickWall, MASONRY } from 'daedala/solvers/bonds';

const a = process.argv.slice(2), A = {};
for (let i = 0; i < a.length; i++) if (a[i].startsWith('--')) A[a[i].slice(2)] = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true;
const st = lab.stations.find(s => s.id === 'wreck') ?? { id: 'wreck', role: 'BONDS', centre: [12.6, 0, 3.2] };
const out = ROOT + `web/public/data/bonds/${A.out ?? 'wreck'}/`, mass = +(A.mass ?? 300), speed = +(A.speed ?? 5), seconds = +(A.seconds ?? 1.6);
mkdirSync(out, { recursive: true });
const R = await (async () => { const m = await import('@dimforge/rapier3d-simd-compat'); const r = m.default ?? m; await r.init(); return r; })();
const bricks = 10, courses = 25, [l, t, h] = MASONRY.brick, j = MASONRY.joint, Lw = bricks * (l + j), Hw = courses * (h + j);
const O = [st.centre[0], st.centre[1], st.centre[2]];   // the wall's foot, middle (world); the run is about the origin
const hit = [Lw / 2, 0.72];   // where the ball strikes, in the wall's own coordinates (from its left end, up)
const wall = brickWall({ bricks, courses, origin: [-Lw / 2, 0, -t / 2], seed: 11, split: c => Math.hypot(c[0] + Lw / 2 - hit[0], c[1] - hit[1]) < 0.45 ? 4 : 2 });
for (const p of wall.pieces) p.box = p.brickBox;
const dt = 1e-5, w = createRigidWorld(R, { dt, maxSpeed: 150, size: 0.1, gap: 0.001, friction: MASONRY.friction, restitution: 0 });
w.addStatic(new Float32Array([-8, 0, -8, 8, 0, -8, 8, 0, 8, -8, 0, 8]), new Uint32Array([0, 2, 1, 0, 3, 2]));
w.addPieces(wall.pieces);
const net = w.addBonds(wall.bonds);
// the ball on its line: at the bottom of its arc it touches the wall's back face (z = -t/2) moving +z at `speed`; started
// 0.2 rad up the arc, with the speed energy says it has there
const r = Math.cbrt(mass / 7850 / (4 / 3 * Math.PI)), L = 4, g = 9.81, phi0 = 0.2;
const bottom = [hit[0] - Lw / 2, hit[1], -t / 2 - r - 0.002], pivot = [bottom[0], bottom[1] + L, bottom[2]];
const v0 = Math.sqrt(speed * speed - 2 * g * L * (1 - Math.cos(phi0)));
const start = [pivot[0], pivot[1] - L * Math.cos(phi0), pivot[2] - L * Math.sin(phi0)], vStart = [0, -v0 * Math.sin(phi0), v0 * Math.cos(phi0)];
const ballK = w.addSphere(start, r, { density: 7850, velocity: vStart, restitution: 0.2, ccd: false });
w.addRope(ballK, [0, 0, 0], pivot, L);
const all = wall.pieces, np = all.length, bounds = wallBounds(all);
const tri = all.map(p => pieceTriangles(p, bounds, 0)), V = tri.reduce((s, q) => s + q.position.length / 3, 0);
const gp = new Float32Array(V * 3), gn = new Float32Array(V * 3), gb = new Float32Array(V * 4), gu = new Float32Array(V * 2), gr = new Float32Array(V * 3), gt = new Float32Array(V * 3), gz = new Float32Array(V * 2), gf = new Uint8Array(V), gj = new Uint8Array(V), gi = new Uint16Array(V);
let o = 0; tri.forEach((q, k) => { const n = q.position.length / 3; gp.set(q.position, o * 3); gn.set(q.normal, o * 3); gb.set(q.bb, o * 4); gu.set(q.buv, o * 2); gr.set(q.rest, o * 3); gt.set(q.tan, o * 3); gz.set(q.fsz, o * 2); for (let i = 0; i < n; i++) { gf[o + i] = q.fresh[i] ? 255 : 0; gj[o + i] = q.joint[i] ? 255 : 0; gi[o + i] = k; } o += n; });
// frames: 1,000 a second for 0.25 s after the blow, 200 after; the blow comes about 0.16 s in
const tHit = L * phi0 / ((v0 + speed) / 2), times = [];
for (let tt = 0; tt <= seconds + 1e-9;) { times.push(+tt.toFixed(5)); tt += tt < tHit + 0.25 ? 0.001 : 0.005; }
const xf = new Float32Array(times.length * np * 7), bt = new Float32Array(times.length * 6), events = [];
const capture = f => {
  for (let k = 0; k < np; k++) { const { t: p, q } = w.transform(k), jj = (f * np + k) * 7; xf[jj] = p.x + O[0]; xf[jj + 1] = p.y + O[1]; xf[jj + 2] = p.z + O[2]; xf[jj + 3] = q.x; xf[jj + 4] = q.y; xf[jj + 5] = q.z; xf[jj + 6] = q.w; }
  const b = w.body(ballK), p = b.translation(), v = b.linvel(); bt.set([p.x + O[0], p.y + O[1], p.z + O[2], v.x, v.y, v.z], f * 6);
};
const T0 = performance.now();
let tt = 0, hitAt = null, vPrev = vStart.slice();
capture(0);
for (let f = 1; f < times.length; f++) {
  while (tt < times[f] - 1e-9) {
    w.step(); tt += dt;
    const b = w.body(ballK), v = b.linvel();
    if (hitAt === null && Math.hypot(v.x - vPrev[0], v.y - vPrev[1], v.z - vPrev[2]) > 0.05 && b.translation().z > -t / 2 - r - 0.004) { hitAt = tt; const p = b.translation(); events.push({ t: +tt.toFixed(5), kind: 'hit', p: [p.x + O[0], p.y + O[1], p.z + r + O[2]], speed: +Math.hypot(vPrev[0], vPrev[1], vPrev[2]).toFixed(2), energy: +(0.5 * mass * speed * speed).toFixed(0), mass, size: 2 * r, material: 'brick wall' }); }
    vPrev = [v.x, v.y, v.z];
    for (const e of net.events) {
      const kind = e.kind === 'brick' ? 'break' : 'crack', at = [e.at[0] + O[0], e.at[1] + O[1], e.at[2] + O[2]], prev = events[events.length - 1];
      if (prev && Math.abs(prev.t - tt) < 0.002 && prev.kind === kind && Math.hypot(prev.p[0] - at[0], prev.p[1] - at[1], prev.p[2] - at[2]) < 0.15) { prev.count++; continue; }
      const B = net.list[e.bond], k = B.b >= 0 ? B.b : B.a, vb = w.velocity(k);
      events.push({ t: +tt.toFixed(5), kind, p: at.map(x => +x.toFixed(3)), speed: +Math.hypot(vb.x, vb.y, vb.z).toFixed(2), energy: 0, mass: +w.body(k).mass().toFixed(2), size: 0.1, count: 1, material: kind === 'break' ? 'brick' : 'mortar', mode: e.mode });
    }
  }
  capture(f);
}
const simS = (performance.now() - T0) / 1000;
// what came down: pieces that ended more than 10 cm from where they stood
let fallen = 0, fallenMass = 0; const last = times.length - 1;
for (let k = 0; k < np; k++) { const jj = (last * np + k) * 7, c = all[k].c; if (Math.hypot(xf[jj] - O[0] - c[0], xf[jj + 1] - O[1] - c[1], xf[jj + 2] - O[2] - c[2]) > 0.1) { fallen++; fallenMass += w.body(k).mass(); } }
const crack = net.list.map((b, i) => ((b.kind === 'bed' || b.kind === 'head') && (!b.alive || b.fmax > 5)) ? b.kind : null).filter(Boolean);
const wr = (nm, arr) => { writeFileSync(out + nm, Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength)); return arr.byteLength; };
let bytes = 0;
for (const [nm, arr] of [['geo_pos', gp], ['geo_nrm', gn], ['geo_bb', gb], ['geo_fresh', gf], ['geo_joint', gj], ['geo_buv', gu], ['geo_rest', gr], ['geo_tan', gt], ['geo_fsz', gz], ['geo_piece', gi], ['xf', xf], ['ball', bt], ['times', Float32Array.from(times)]]) bytes += wr(nm, arr);
const meta = {
  station: st.id, geoVersion: 2, lengthAxis: 0, solver: 'Bonded bricks: a network of mortar and brick bonds (tension, shear, compression, fracture energy) on Rapier rigid bodies', material: 'clay brick in mortar',
  fps: 1000, frames: times.length, timesFile: 'times', duration: times[last], tHit: hitAt, events, pieces: np, pieceBrick: all.map(p => p.brick),
  wall: { length: Lw, height: Hw, bricks, courses, centre: O }, wrecking: { mass, speed, radius: +r.toFixed(4), pivot: pivot.map((x, k) => x + O[k]), length: L, energy: 0.5 * mass * speed * speed },
  checks: {
    cameDown: { pieces: fallen, of: np, massKg: +fallenMass.toFixed(0) },
    mortarFirst: { brokenJoints: (net.counts.bed ?? 0) + (net.counts.head ?? 0) + (net.counts.footing ?? 0), brokenBrick: net.counts.brick ?? 0, source: 'masonry fails at its joints: 0.16 MPa bond against 6.31 MPa brick (Korswagen et al. 2020; TU Delft 2019)' },
    steppedCrack: { bed: crack.filter(k => k === 'bed').length, head: crack.filter(k => k === 'head').length },
  },
  bytes, substep: dt, timing: { simSeconds: +simS.toFixed(1) },
};
writeFileSync(out + 'meta.json', JSON.stringify(meta));
console.log(`wrote ${out} (${(bytes / 1e6).toFixed(1)} MB) in ${simS.toFixed(0)} s; ${np} pieces, ${times.length} frames; hit at ${hitAt?.toFixed(3)} s; ${fallen} pieces (${fallenMass.toFixed(0)} kg) came down; broken ${JSON.stringify(net.counts)}`);
w.free();
