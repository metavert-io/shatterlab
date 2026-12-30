// SOLIDS' baked pieces against what holds them up: every piece, the ball and every chip, placed as the page places them
// (web/src/solids/xf.js, a bending piece with its last MPM frame's displacements; the chips' flight as baked.js flies
// them), at every rigid frame, tested against the stands as PROPS draws them, the rail and the floor
// (tools/solids/stand-colliders.mjs: each drawn part's convex hull, queried by its own face planes).
//   - nothing passes through: no vertex of a shown piece more than HOLD_TOL inside a drawn part or below the floor at any
//     rigid frame, the ball's surface no more than HOLD_TOL into its own station's stand, the rail or the floor (down the
//     line it goes on to the next station's bake), no chip's path into one before it lands (each 0.5 ms of its flight a
//     segment against the parts: a chip lands on what it meets, top or side);
//   - what the clamps grip stays gripped: a piece with a vertex at rest a cell or more inside a clamp (lab.json's
//     stand.clamps) moves under 0.1 mm from where it is at the hand-off over the rigid phase (in the MPM it rings).
//   node --import ./tools/register.mjs tools/solids/hold-check.mjs [--data web/public/data/solids] [--only wood-end] [--json]
import { readFileSync, existsSync } from 'node:fs';
import { decodeMotion, poseAt, placeAt } from '../../web/src/solids/xf.js';
import { lab, stationById } from '../../web/src/shared/lab.js';
import { lineHulls, depthInside, firstHit } from './stand-colliders.mjs';

// (chosen: Rapier's contacts let a resting body sink a fraction of a millimetre into what it rests on, and a piece's
// collider is the hull of its parts: a millimetre is under a pixel of the closest shot)
export const HOLD_TOL = 1e-3;
const IDS = ['plate', 'ice', 'wood-side', 'wood-end', 'brick', 'concrete'];
const FILES = { mesh_rest: Float32Array, mesh_piece: Uint16Array, xf: Int16Array, xf_box: Float32Array, piece_rest: Float32Array, rigid_ball: Float32Array, dust: Float32Array, dust2: Float32Array, resid: Int8Array, resid_scale: Float32Array };

export async function checkHold(dataDir, only = null) {
  // (each part as its hull's face planes: exact queries, not Rapier's, whose point queries on a hull are off by millimetres)
  const cols = lineHulls(lab);
  const depthIn = (x, y, z, near) => {
    let worst = 0, where = null;
    if (y < 0) { worst = -y; where = 'floor'; }
    for (const { p, P } of near) {
      if (x < p.lo[0] || x > p.hi[0] || y < p.lo[1] || y > p.hi[1] || z < p.lo[2] || z > p.hi[2]) continue;
      const d = depthInside(P, x, y, z);
      if (d > worst) { worst = d; where = p.name; }
    }
    return [worst, where];
  };
  const nearOf = (c, r) => cols.filter(({ p }) => c[0] + r > p.lo[0] && c[0] - r < p.hi[0] && c[1] + r > p.lo[1] && c[1] - r < p.hi[1] && c[2] + r > p.lo[2] && c[2] - r < p.hi[2]);
  // (the ball's surface sampled: 642 points spread evenly over it (a Fibonacci lattice), under 0.1 mm from the sphere
  // between them at its radius)
  const SPH = Array.from({ length: 642 }, (_, i) => { const y = 1 - (2 * i + 1) / 642, r = Math.sqrt(1 - y * y), a = i * Math.PI * (3 - Math.sqrt(5)); return [r * Math.cos(a), y, r * Math.sin(a)]; });
  const out = {};
  for (const id of IDS) {
    if (only && !only.includes(id)) continue;
    const dir = `${dataDir}/${id}`; if (!existsSync(`${dir}/meta.json`)) continue;
    const m = JSON.parse(readFileSync(`${dir}/meta.json`, 'utf8')), d = {};
    for (const [k, T] of Object.entries(FILES)) { const f = `${dir}/${k}`; if (!existsSync(f)) continue; const b = readFileSync(f); d[k] = new T(b.buffer, b.byteOffset, b.byteLength / T.BYTES_PER_ELEMENT); }
    const M = decodeMotion(m, d), st = stationById(id), P = m.pieces, SP = m.solidPieces ?? P, V = d.mesh_piece.length;
    const vertsOf = Array.from({ length: P }, () => []); for (let v = 0; v < V; v++) vertsOf[d.mesh_piece[v]].push(v);
    // (each vertex as the page draws it after the hand-off: a bending piece's vertex (the first meta.bending.vertices) with
    // the last MPM frame's displacement from its piece's rigid motion, in the piece's frame; the rest as they are at rest)
    const ND = m.bending?.vertices ?? 0, kL = m.frames - 1, sc = ND ? d.resid_scale[kL] / 127 : 0;
    const restOf = v => { const X = [d.mesh_rest[v * 3], d.mesh_rest[v * 3 + 1], d.mesh_rest[v * 3 + 2]]; if (v < ND) for (let c = 0; c < 3; c++) X[c] += d.resid[(kL * ND + v) * 3 + c] * sc; return X; };
    // (gripped: a vertex at rest a cell or more inside a clamp)
    const clamps = (st.stand.clamps ?? []).map(k => ({ lo: k.centre.map((x, c) => x - k.size[c] / 2 + m.dx), hi: k.centre.map((x, c) => x + k.size[c] / 2 - m.dx) }));
    const gripped = new Set();
    for (let v = 0; v < V; v++) { const X = [d.mesh_rest[v * 3], d.mesh_rest[v * 3 + 1], d.mesh_rest[v * 3 + 2]]; if (clamps.some(b => X.every((x, c) => x > b.lo[c] && x < b.hi[c]))) gripped.add(d.mesh_piece[v]); }
    const pose = new Array(8), r = { pieces: { worst: 0, at: '', through: 0, startInside: 0 }, ball: { worst: 0, at: '' }, chips: { through: 0, worst: 0, at: '' }, gripped: { pieces: gripped.size, moved: 0, worstMm: 0 } };
    const throughP = new Set(), per = new Map();
    for (let k = m.frames - 1; k < m.frames + m.framesRigid; k++) {
      for (let p = 0; p < SP; p++) {
        poseAt(M, m, k, p, pose); if (!(pose[3] > 0.5)) continue;
        const near = nearOf(pose, M.rad[p] + 1e-3); if (!near.length && pose[1] - M.rad[p] > 0) continue;
        let worst = 0, where = null;
        for (const v of vertsOf[p]) {
          const x = placeAt(M, p, pose, restOf(v));
          const [dd, w] = depthIn(x[0], x[1], x[2], near); if (dd > worst) { worst = dd; where = w; }
        }
        if (worst > r.pieces.worst) { r.pieces.worst = worst; r.pieces.at = `piece ${p} (${(m.pieceMass?.[p] ?? 0) * 1000 | 0} g) in ${where} at ${(((m.tHandoff - m.tContact) + (k - m.frames + 1) / m.fpsRigid) * 1000).toFixed(1)} ms`; }
        if (worst > HOLD_TOL) {
          throughP.add(p); if (k === m.frames - 1) r.pieces.startInside++;
          const e = per.get(p) ?? { piece: p, grams: +((m.pieceMass?.[p] ?? 0) * 1000).toFixed(2), verts: vertsOf[p].length, first: k, mm: 0 }; per.set(p, e);
          if (worst * 1000 > e.mm) { e.mm = +(worst * 1000).toFixed(2); e.at = k; e.in = where; }
        }
      }
    }
    r.pieces.through = throughP.size;
    // (the deepest few, for --json: each its first and deepest rigid frame, counted from the hand-off)
    r.pieces.list = [...per.values()].sort((a, b) => b.mm - a.mm).slice(0, 20).map(e => ({ ...e, first: e.first - (m.frames - 1), at: e.at - (m.frames - 1) }));
    // (the gripped pieces: how far each moves from where it is at the hand-off, over the rigid phase)
    for (const p of gripped) {
      const pts = [vertsOf[p][0], M.far[p]].filter(v => v >= 0).map(restOf);
      poseAt(M, m, m.frames - 1, p, pose); const at0 = pts.map(X => placeAt(M, p, pose, X)); let worst = 0;
      for (let k = m.frames - 1; k < m.frames + m.framesRigid; k++) { poseAt(M, m, k, p, pose); pts.forEach((X, j) => { const a = placeAt(M, p, pose, X); worst = Math.max(worst, Math.hypot(a[0] - at0[j][0], a[1] - at0[j][1], a[2] - at0[j][2])); }); }
      r.gripped.worstMm = Math.max(r.gripped.worstMm, +(worst * 1000).toFixed(2)); if (worst > 1e-4) r.gripped.moved++;
    }
    // the ball
    const Rb = lab.ball.diameter / 2, B = d.rigid_ball;
    if (B) for (let k = 0; k < B.length / 6; k++) {
      const c = [B[k * 6], B[k * 6 + 1], B[k * 6 + 2]], near = nearOf(c, Rb).filter(({ p }) => p.name.startsWith(id + ':') || p.name.startsWith('rail:'));
      let worst = Math.max(0, Rb - c[1]), where = worst > 0 ? 'floor' : null;
      for (const { p, P } of near) for (const u of SPH) {
        const pen = depthInside(P, c[0] + u[0] * Rb, c[1] + u[1] * Rb, c[2] + u[2] * Rb);
        if (pen > worst) { worst = pen; where = p.name; }
      }
      if (worst > r.ball.worst) { r.ball.worst = worst; r.ball.at = `${where} at rigid frame ${k}`; }
    }
    // the chips, flown as the page flies them (baked.js): its path from when it is thrown to where it lands, in 0.5 ms
    // segments, each against the parts and the floor; one that meets them before it lands (more than HOLD_TOL and its
    // size short of where it stops) is a chip through
    if (d.dust && d.dust2) {
      const n = d.dust.length / 8, g = lab.air.g;
      for (let j = 0; j < n; j++) {
        const D = d.dust.subarray(j * 8, j * 8 + 8), D2 = d.dust2.subarray(j * 4, j * 4 + 4), [tau, tl, Ld] = D2, t0 = D[3], vh = Math.max(Math.hypot(D[4], D[6]), 1e-6);
        const at = t => { const tt = Math.max(0, t - t0), ex = 1 - Math.exp(-tt / tau), sh = Ld * Math.log(1 + vh * tt / Ld) / vh; return [D[0] + D[4] * sh, D[1] + (D[5] + tau * g) * tau * ex - tau * g * tt, D[2] + D[6] * sh]; };
        const end = at(tl); let a = at(t0), hitAt = null;
        for (let t = t0 + 5e-4; t < tl + 5e-4 && !hitAt; t += 5e-4) {
          const b = at(Math.min(t, tl)), dv = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...dv);
          if (L > 0) { const h = firstHit(cols, a, b); if (h) { const q = a.map((x, c) => x + dv[c] * h.t); if (Math.hypot(...q.map((x, c) => x - end[c])) > HOLD_TOL + D[7]) hitAt = [q, h.name, Math.hypot(...q.map((x, c) => x - end[c]))]; } }
          a = b;
        }
        if (hitAt) { r.chips.through++; if (hitAt[2] > r.chips.worst) { r.chips.worst = hitAt[2]; r.chips.at = `chip ${j} met ${hitAt[1]} ${(hitAt[2] * 1000).toFixed(1)} mm before it stops`; } }
      }
    }
    r.pieces.worst = +(r.pieces.worst * 1000).toFixed(2); r.ball.worst = +(r.ball.worst * 1000).toFixed(2); r.chips.worst = +(r.chips.worst * 1000).toFixed(2);
    r.ok = r.pieces.through === 0 && r.ball.worst <= HOLD_TOL * 1000 && r.chips.through === 0 && r.gripped.moved === 0;
    out[id] = r;
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2), opt = k => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
  const res = await checkHold(opt('--data') ?? 'web/public/data/solids', opt('--only')?.split(','));
  if (a.includes('--json')) console.log(JSON.stringify(res, null, 1));
  else for (const [id, r] of Object.entries(res)) console.log(`${id.padEnd(10)} ${r.ok ? 'ok  ' : 'FAIL'} pieces through ${r.pieces.through} (deepest ${r.pieces.worst} mm: ${r.pieces.at || '-'}; ${r.pieces.startInside} inside at the hand-off), ball ${r.ball.worst} mm (${r.ball.at || '-'}), chips through ${r.chips.through} (deepest ${r.chips.worst} mm: ${r.chips.at || '-'}), gripped ${r.gripped.pieces} pieces, ${r.gripped.moved} moved (most ${r.gripped.worstMm} mm)`);
}
