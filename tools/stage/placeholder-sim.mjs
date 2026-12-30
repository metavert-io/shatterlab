// STAGE's placeholder for one station: the target cut by Daedala's fracture (scenes/stage/placeholders.ts), struck by the
// ball in Rapier through web/src/stage/glued.js (the same run the page's live mode makes), the run recorded and written to
// web/public/data/stage/<station>/ for the page:
//   meta.json         { station, solver, material, pieces, frames, times: [s], duration, fps, ballIn, ballOut, events, ... }
//   mesh_pos  f32x3   each triangle corner about its piece's centre (flat-shaded: corners not shared)
//   mesh_nrm  i8x4    the face's normal, w = 127 on a cut face (inside), 0 on the target's own surface
//   mesh_piece u16    the corner's piece
//   pieces    f32x5   per piece: centre xyz, bounding radius, volume
//   hull      f32x3   each piece's hull points about its centre (hull_start u32: where each piece's points start; N + 1)
//   nbr       u16x2   pieces that share a face; anchored u8: pieces touching what holds the target
//   xf        f32x7   [frame][piece] position, rotation (x, y, z, w)
//   ball      f32x6   [frame] the ball's position and velocity (inside the window; after it leaves, where it left)
//   dust      f32x8   emitters: position, start time, velocity, size (where pieces were let go, and moving)
import { mkdirSync, writeFileSync } from 'node:fs';
import { graph, cook } from 'daedala';
import { createGluedRun } from '../../web/src/stage/glued.js';
import { buildPlaceholder, PLACEHOLDER } from '../../scenes/stage/placeholders.ts';
import { ROOT } from '../daedala-dir.mjs';

let R = null;
export async function rapier() { if (!R) { const m = await import('@dimforge/rapier3d-simd-compat'); R = m.default ?? m; await R.init(); } return R; }

// ---- cook the cuts (cached by Daedala)
export async function cookPieces(ids, lab) {
  const G = graph('placeholder-bake', g => { const outs = ids.map(id => buildPlaceholder(g, id, lab).pieces); g.output(...outs); });
  G.file = ROOT + 'scenes/stage/placeholders.ts';
  const { values } = await cook(G, { cacheDir: ROOT + '.daedala/cache/', targets: ids.map(id => `${id}_pieces`) });
  return new Map(ids.map(id => [id, values.get(`${id}_pieces`)]));
}

// ---- a cut target -> pieces: centres, meshes, hulls, neighbours, holds
export function piecesOf(geo, station, P) {
  const pc = geo.prims.data('piece'), ins = geo.prims.data('inside'), Pp = geo.P;
  const byPiece = new Map();
  for (let q = 0; q < geo.primCount; q++) { const k = pc[q]; let a = byPiece.get(k); if (!a) byPiece.set(k, a = []); a.push(q); }
  const keys = [...byPiece.keys()].sort((a, b) => a - b);
  const pieces = [], tri = { pos: [], nrm: [], piece: [] };
  const pt = i => [Pp[i * 3], Pp[i * 3 + 1], Pp[i * 3 + 2]];
  keys.forEach((key, k) => {
    const prims = byPiece.get(key), tris = [];
    for (const q of prims) { const a = geo.primStart[q], b = geo.primStart[q + 1]; for (let v = a + 1; v + 1 < b; v++) tris.push([geo.vertPoint[a], geo.vertPoint[v], geo.vertPoint[v + 1], ins[q]]); }
    // centre of volume (signed tetrahedra from the origin)
    let V = 0; const C = [0, 0, 0];
    for (const [i, j, l] of tris) { const A = pt(i), Bq = pt(j), Cq = pt(l), v = (A[0] * (Bq[1] * Cq[2] - Bq[2] * Cq[1]) - A[1] * (Bq[0] * Cq[2] - Bq[2] * Cq[0]) + A[2] * (Bq[0] * Cq[1] - Bq[1] * Cq[0])) / 6; V += v; for (let c = 0; c < 3; c++) C[c] += v * (A[c] + Bq[c] + Cq[c]) / 4; }
    const c = V > 1e-12 ? C.map(x => x / V) : pt(tris[0][0]);
    const ids = new Set(); for (const t of tris) for (let m = 0; m < 3; m++) ids.add(t[m]);
    const hullPts = [], uniq = [...ids]; let r = 0;
    for (const i of uniq) { const p = pt(i), d = [p[0] - c[0], p[1] - c[1], p[2] - c[2]], l = Math.hypot(...d); r = Math.max(r, l); const s = l > 0 ? Math.max(1 - 0.00015 / l, 0.6) : 1; hullPts.push(d[0] * s, d[1] * s, d[2] * s); }
    for (const [i, j, l, inside] of tris) {
      const A = pt(i), Bq = pt(j), Cq = pt(l), e1 = [Bq[0] - A[0], Bq[1] - A[1], Bq[2] - A[2]], e2 = [Cq[0] - A[0], Cq[1] - A[1], Cq[2] - A[2]];
      const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], nl = Math.hypot(...n) || 1;
      for (const X of [A, Bq, Cq]) { tri.pos.push(X[0] - c[0], X[1] - c[1], X[2] - c[2]); tri.nrm.push(Math.round(n[0] / nl * 127), Math.round(n[1] / nl * 127), Math.round(n[2] / nl * 127), inside ? 127 : 0); tri.piece.push(k); }
    }
    pieces.push({ c, r, volume: Math.abs(V), hull: Float32Array.from(hullPts), points: uniq.map(pt) });
  });
  // neighbours: pieces sharing three or more corners (a face of the cut), found by corners quantised to 0.1 mm
  const cell = new Map(), q = p => p.map(x => Math.round(x * 1e4)).join(',');
  pieces.forEach((p, k) => { for (const x of p.points) { const key = q(x); let s = cell.get(key); if (!s) cell.set(key, s = new Set()); s.add(k); } });
  const shared = new Map();
  for (const s of cell.values()) { const a = [...s]; for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) { const key = a[i] < a[j] ? a[i] * 65536 + a[j] : a[j] * 65536 + a[i]; shared.set(key, (shared.get(key) ?? 0) + 1); } }
  const neighbours = [...shared.entries()].filter(([, n]) => n >= 3).map(([key]) => [Math.floor(key / 65536), key % 65536]);
  // what holds the target: the clamps' grip, or the table, or the floor (a wall: every brick held, as by its mortar)
  const S = station.stand, anchored = new Uint8Array(pieces.length);
  const inBox = (p, b, m = 0.001) => [0, 1, 2].every(k => p[k] >= b.centre[k] - b.size[k] / 2 - m && p[k] <= b.centre[k] + b.size[k] / 2 + m);
  pieces.forEach((p, k) => {
    if (S.kind === 'floor') { anchored[k] = 1; return; }
    if (S.clamps.length) { if (p.points.some(x => S.clamps.some(b => inBox(x, b)))) anchored[k] = 1; }
    else if (p.points.some(x => x[1] <= station.target.base + 0.0015)) anchored[k] = 1;
  });
  return { pieces, tri, neighbours, anchored };
}

export { staticsFor as staticsOf } from '../../web/src/stage/statics.js';
import { staticsFor as staticsOf } from '../../web/src/stage/statics.js';

const MATERIAL_SOUND = { 'annealed glass': 'shatter', 'tempered glass': 'shatter', 'laminated glass': 'crack', ceramic: 'break', wood: 'split', ice: 'snap', 'clay brick': 'crumble', concrete: 'crumble', 'brick wall': 'crumble', 'sheet metal': 'tear' };

// ---- the strike: run, record, write
export async function simulate(lab, station, cut, ballIn, { outDir, duration = 0.9 } = {}) {
  const R = await rapier(), P = PLACEHOLDER[station.id];
  const { pieces, tri, neighbours, anchored } = cut;
  const T0 = performance.now();
  const run = createGluedRun(R, { lab, station, pieces, neighbours, anchored, glue: P.glue, density: P.density, statics: staticsOf(station), ballIn, dt: 5e-5 });
  const N = pieces.length, times = [], xf = [], ball = [], dustE = [];
  let next = 0, steps = 0, ballDone = null;
  const relSeen = new Uint8Array(N), relT = new Float32Array(N).fill(-1);
  const rec = () => {
    times.push(run.t);
    for (let k = 0; k < N; k++) { const { p, q } = run.transform(k); xf.push(p.x, p.y, p.z, q.x, q.y, q.z, q.w); }
    const b = ballDone ?? run.ball(); ball.push(...b.p, ...b.v);
  };
  rec();
  while (run.t < duration) {
    const sinceHit = run.firstHit < 0 ? -1 : run.t - run.firstHit;
    const fine = run.firstHit < 0 || sinceHit < 0.06 || (!run.ballOut && sinceHit < 0.2);
    run.step(fine ? 5e-5 : 2.5e-4); steps++;
    if (run.ballOut && !ballDone) ballDone = { p: run.ballOut.p, v: run.ballOut.v };
    // pieces just let go: dust emitters 2 ms later, once they move
    for (let k = 0; k < N; k++) if (run.released[k] && !relSeen[k]) { relSeen[k] = 1; relT[k] = run.t; }
    for (let k = 0; k < N; k++) if (relSeen[k] === 1 && run.t - relT[k] >= 0.002) {
      relSeen[k] = 2; const { p } = run.transform(k), v = run.velocity(k);
      dustE.push(p.x, p.y, p.z, relT[k], v.x, v.y, v.z, Math.cbrt(pieces[k].volume));
    }
    const interval = run.firstHit < 0 ? 1 / 2000 : sinceHit < 0.05 ? 1 / 2000 : sinceHit < 0.2 ? 1 / 500 : 1 / 120;
    if (run.t >= next + interval - 1e-9) { rec(); next = run.t; }
  }
  if (times[times.length - 1] < run.t - 1e-6) rec();
  const simMs = performance.now() - T0;
  const out = run.ballOut ?? (() => { const b = run.ball(); return { stopped: true, t: run.t, p: b.p, v: b.v }; })();
  if (run.ballOut && run.ballOut.v[0] <= 0) out.stopped = true;

  // ---- events: the ball's first touch, pieces let go (grouped by half a millisecond), pieces landing (from the frames)
  const vol = k => pieces[k].volume, size = k => Math.cbrt(pieces[k].volume);
  const events = [];
  const speedAt = t => { let i = 0; while (i + 1 < times.length && times[i + 1] <= t) i++; const o = i * 6; return Math.hypot(ball[o + 3], ball[o + 4], ball[o + 5]); };
  for (const e of run.events) if (e.kind === 'hit') events.push({ t: e.t, kind: 'hit', p: e.p, speed: e.speed, mass: lab.ball.mass, size: lab.ball.diameter, material: P.mat });
  const rel = run.events.filter(e => e.kind === 'release').sort((a, b) => a.t - b.t);
  for (let i = 0; i < rel.length;) {
    const t0 = rel[i].t, grp = []; while (i < rel.length && rel[i].t < t0 + 0.0005) grp.push(rel[i++]);
    const m = grp.reduce((a, e) => a + vol(e.piece) * P.density, 0), p = [0, 1, 2].map(c => grp.reduce((a, e) => a + e.p[c], 0) / grp.length);
    events.push({ t: t0, kind: grp.some(e => e.why !== 'fall') ? (MATERIAL_SOUND[P.mat] ?? 'break') : 'break', p, count: grp.length, mass: m, size: grp.reduce((a, e) => a + size(e.piece), 0) / grp.length, speed: speedAt(t0), material: P.mat });
  }
  // landings: a piece's downward speed over 1 m/s gone in a frame, near the floor or the table
  const fl = [];
  for (let f = 1; f + 1 < times.length; f++) {
    const dt0 = times[f] - times[f - 1], dt1 = times[f + 1] - times[f];
    if (dt0 <= 0 || dt1 <= 0) continue;
    for (let k = 0; k < N; k++) {
      if (!run.released[k]) continue;
      const o0 = ((f - 1) * N + k) * 7, o1 = (f * N + k) * 7, o2 = ((f + 1) * N + k) * 7;
      const vy0 = (xf[o1 + 1] - xf[o0 + 1]) / dt0, vy1 = (xf[o2 + 1] - xf[o1 + 1]) / dt1;
      if (vy0 < -1 && vy1 > vy0 * 0.35 && xf[o1 + 1] < pieces[k].r + 0.03 + Math.max(0, station.stand.kind === 'table' ? station.stand.top : 0)) fl.push({ t: times[f], k, speed: -vy0, p: [xf[o1], xf[o1 + 1], xf[o1 + 2]] });
    }
  }
  fl.sort((a, b) => a.t - b.t);
  for (let i = 0; i < fl.length;) {
    const t0 = fl[i].t, g = []; while (i < fl.length && fl[i].t < t0 + 0.004) g.push(fl[i++]);
    events.push({ t: t0, kind: 'land', p: g[0].p, count: g.length, speed: Math.max(...g.map(x => x.speed)), mass: g.reduce((a, x) => a + vol(x.k) * P.density, 0), size: g.reduce((a, x) => a + size(x.k), 0) / g.length, material: P.mat });
  }
  events.sort((a, b) => a.t - b.t);
  const vIn = Math.hypot(...ballIn.v), vOut = Math.hypot(...out.v);
  const freed = run.released.reduce((a, x) => a + x, 0);
  // momentum: the ball's loss against what the pieces carry 5 ms after it left (or at the end)
  run.free();

  mkdirSync(outDir, { recursive: true });
  const files = {
    mesh_pos: new Float32Array(tri.pos), mesh_nrm: new Int8Array(tri.nrm), mesh_piece: new Uint16Array(tri.piece),
    pieces: Float32Array.from(pieces.flatMap(p => [...p.c, p.r, p.volume])),
    hull: Float32Array.from(pieces.flatMap(p => [...p.hull])), hull_start: Uint32Array.from(pieces.reduce((a, p) => (a.push(a[a.length - 1] + p.hull.length / 3), a), [0])),
    nbr: Uint16Array.from(neighbours.flat()), anchored: anchored,
    xf: new Float32Array(xf), ball: new Float32Array(ball), dust: new Float32Array(dustE),
  };
  let bytes = 0;
  for (const [k, a] of Object.entries(files)) { writeFileSync(outDir + k + '.bin', Buffer.from(a.buffer, a.byteOffset, a.byteLength)); bytes += a.byteLength; }
  const meta = {
    station: station.id, material: P.mat, placeholder: true,
    solver: 'placeholder: Daedala fracture (Voronoi) + Rapier rigid pieces, held until struck',
    pieces: N, triangles: tri.piece.length / 3, frames: times.length, times: times.map(t => +t.toFixed(6)), duration: +run.t.toFixed(5), fps: 2000,
    ballIn, ballOut: out, speedIn: +vIn.toFixed(3), speedOut: +vOut.toFixed(3), retention: +(out.stopped ? 0 : vOut / vIn).toFixed(4),
    freed, steps, simMs: Math.round(simMs), glue: P.glue, density: P.density, dust: dustE.length / 8, events, bytes: bytes + 4096,
  };
  writeFileSync(outDir + 'meta.json', JSON.stringify(meta));
  return meta;
}
