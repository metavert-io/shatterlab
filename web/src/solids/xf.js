// SOLIDS' baked pieces' motion, without three.js: the page's player (baked.js), the checks (scenes/solids/baked-checks.ts)
// and the probes (tools/solids/motion-check.mjs) all place the pieces with these same functions.
//
// Each piece's transform at every kept frame places its rest shape: x = c + R (X - X0 + r) for a vertex at rest X (world),
// X0 the piece's rest centre, c where that centre is, R its rotation, r what it bends. Between frames the centre goes in a
// straight line and the rotation turns at the piece's own spin (the frames' mean, with what that misses of the next frame
// spread over the interval), so a fragment spinning faster than half a turn a kept frame turns the right way. Over the
// MPM frames, where pieces bend, the page draws each vertex on the straight line between its places at the two frames
// (both frames' transforms and residuals go to the shader). (Format 3 kept the place
// of the world's origin, t = c - R X0, which swung pieces metres off their path between frames, and amplified its int16
// steps by the distance from the origin: format 3 is still read, its centres recovered, without the spin.)
//
//   const M = decodeMotion(meta, files)  -> { P, FT, X0, rad, F (Float32Array [frame][piece] c3, shown, q4, w3, 0) }
//   frameAt(meta, t) -> fractional frame index (or -1: the whole target shows)
//   poseAt(M, meta, fr, p, out) -> out = [c3, shown, q4] for piece p at frame fr
//   placeAt(M, pose, X, out) -> the point X (world, rest) of the piece placed by pose
export const STRIDE = 12;

export const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
export function qrot(q, v) { const [x, y, z, w] = q, ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2], iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2]; return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x]; }
// the rotation by the vector w (its length the angle)
export function qexp(w) { const a = Math.hypot(w[0], w[1], w[2]); if (a < 1e-12) return [0, 0, 0, 1]; const s = Math.sin(a / 2) / a; return [w[0] * s, w[1] * s, w[2] * s, Math.cos(a / 2)]; }
// its inverse: the rotation vector of a unit quaternion with w >= 0 (angle in [0, pi])
export function qlog(q) { const s = Math.hypot(q[0], q[1], q[2]); if (s < 1e-12) return [0, 0, 0]; const a = 2 * Math.atan2(s, q[3]); return [q[0] / s * a, q[1] / s * a, q[2] / s * a]; }

// each piece's rest centre (the mean of its vertices) and radius (its farthest vertex from it)
export function pieceRest(P, rest, piece) {
  const X0 = new Float64Array(P * 3), n = new Float64Array(P), rad = new Float64Array(P), far = new Int32Array(P).fill(-1);
  for (let v = 0; v < piece.length; v++) { const p = piece[v]; n[p]++; for (let c = 0; c < 3; c++) X0[p * 3 + c] += rest[v * 3 + c]; }
  for (let p = 0; p < P; p++) for (let c = 0; c < 3; c++) X0[p * 3 + c] /= n[p] || 1;
  for (let v = 0; v < piece.length; v++) { const p = piece[v], d = Math.hypot(rest[v * 3] - X0[p * 3], rest[v * 3 + 1] - X0[p * 3 + 1], rest[v * 3 + 2] - X0[p * 3 + 2]); if (d > rad[p]) { rad[p] = d; far[p] = v; } }
  return { X0, rad, far };
}

// files: { xf: Int16Array, xf_box (format 4: f32 [piece] min3 max3), piece_rest (format 4: f32x3), mesh_rest, mesh_piece }
export function decodeMotion(m, d) {
  const P = m.pieces, FT = m.frames + m.framesRigid, F = new Float32Array(FT * P * STRIDE), X = d.xf;
  const R = pieceRest(P, d.mesh_rest, d.mesh_piece), X0 = d.piece_rest ? Float64Array.from(d.piece_rest) : R.X0;
  const v4 = m.format >= 4, S = v4 ? 12 : 8, wS = v4 ? m.spinScale / 32767 : 0;
  for (let k = 0; k < FT; k++) for (let p = 0; p < P; p++) {
    const o = (k * P + p) * S, f = (k * P + p) * STRIDE;
    const lo = v4 ? [d.xf_box[p * 6], d.xf_box[p * 6 + 1], d.xf_box[p * 6 + 2]] : m.xfBox.min, hi = v4 ? [d.xf_box[p * 6 + 3], d.xf_box[p * 6 + 4], d.xf_box[p * 6 + 5]] : m.xfBox.max;
    let q = [X[o + 4], X[o + 5], X[o + 6], X[o + 7]]; const l = Math.hypot(...q) || 1; q = q.map(x => x / l);
    const pos = [0, 1, 2].map(c => (X[o + c] + 32768) * (hi[c] - lo[c]) / 65535 + lo[c]);
    // (format 3 kept t, the origin's place: the centre is t + R X0)
    const c0 = v4 ? pos : (r => [pos[0] + r[0], pos[1] + r[1], pos[2] + r[2]])(qrot(q, [X0[p * 3], X0[p * 3 + 1], X0[p * 3 + 2]]));
    // (each frame's rotation on the same side as the one before: the shorter way round between them)
    if (k > 0) { const g = ((k - 1) * P + p) * STRIDE; if (F[g + 4] * q[0] + F[g + 5] * q[1] + F[g + 6] * q[2] + F[g + 7] * q[3] < 0) q = q.map(x => -x); }
    F.set([c0[0], c0[1], c0[2], X[o + 3] / 32767, q[0], q[1], q[2], q[3], v4 ? X[o + 8] * wS : 0, v4 ? X[o + 9] * wS : 0, v4 ? X[o + 10] * wS : 0, 0], f);
  }
  return { P, FT, X0, rad: R.rad, far: R.far, F, spin: v4, restFrom: m.restFrom };
}

// the MPM frames' times (s after contact): evenly at meta.fps, or at meta.frameTimes (the wood's: dense from the contact
// while it dents and its crater erodes, then at meta.fps). mpmFrame: the fractional MPM frame at s after contact (clamped);
// mpmTime: frame k's time; mpmStep: from frame k to the next
export const mpmTime = (m, k) => (m.frameTimes ? m.frameTimes[Math.max(0, Math.min(m.frames - 1, k))] : k / m.fps);
export const mpmStep = (m, k) => (k + 1 < m.frames ? mpmTime(m, k + 1) - mpmTime(m, k) : 1 / m.fps);
export function mpmFrame(m, s) {
  const T = m.frameTimes;
  if (!T) return s * m.fps;
  if (s <= 0) return s * m.fps;
  if (s >= T[m.frames - 1]) return m.frames - 1 + (s - T[m.frames - 1]) * m.fps;
  let lo = 0, hi = m.frames - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (T[mid] <= s) lo = mid; else hi = mid; }
  return lo + (s - T[lo]) / (T[hi] - T[lo]);
}

// the frame shown at time t (s from the station's entry plane): fractional, MPM frames then the rigid phase's; -1 before
// the first crack reaches a fracture face (the whole target shows)
export function frameAt(m, t) {
  const fMpm = mpmFrame(m, t - m.tContact);
  // (whole until the first fracture face is reached, meta.arrive.first, where the bake says, inside a stored frame too:
  // the wood's and the brick's are reached inside their first)
  if (t < m.tContact || fMpm < m.whole.frames - 1 || (m.arrive && t - m.tContact < m.arrive.first)) return -1;
  return t <= m.tHandoff ? Math.min(m.frames - 1, fMpm) : m.frames + Math.min(m.framesRigid - 1, (t - m.tHandoff) * m.fpsRigid);
}

// piece p's pose at fractional frame fr: out = [cx, cy, cz, shown, qx, qy, qz, qw]
export function poseAt(M, m, fr, p, out = new Array(8)) {
  const FT = M.FT, P = M.P, r = M.restFrom?.[p] ?? FT;
  let k0 = Math.max(0, Math.min(FT - 1, Math.floor(fr))), a = fr - k0;
  // (at rest from frame r on: held there)
  if (k0 >= r) { k0 = r; a = 0; }
  const k1 = Math.min(FT - 1, k0 + 1), A = M.F, o0 = (k0 * P + p) * STRIDE, o1 = (k1 * P + p) * STRIDE;
  if (k1 === k0) a = 0;
  for (let c = 0; c < 3; c++) out[c] = A[o0 + c] + (A[o1 + c] - A[o0 + c]) * a;
  out[3] = a < 0.5 ? A[o0 + 3] : A[o1 + 3];
  const q0 = [A[o0 + 4], A[o0 + 5], A[o0 + 6], A[o0 + 7]], q1 = [A[o1 + 4], A[o1 + 5], A[o1 + 6], A[o1 + 7]];
  let q;
  if (a === 0) q = q0;
  else if (M.spin && k0 >= m.frames) {
    // (the rigid phase: turned on from q0 at the frames' mean spin, and what that misses of q1 (a knock in between, or a
    // spin that changed) spread evenly over the frame, the shorter way: exact at both frames, smooth between, and the
    // right way round however fast it spins)
    const dt = 1 / m.fpsRigid, w = [0, 1, 2].map(c => (A[o0 + 8 + c] + A[o1 + 8 + c]) / 2 * dt);
    const pred = qmul(qexp(w), q0), miss = qmul(q1, [-pred[0], -pred[1], -pred[2], pred[3]]);
    const L = qlog(miss[3] < 0 ? miss.map(x => -x) : miss);
    q = qmul(qexp(L.map(x => x * a)), qmul(qexp(w.map(x => x * a)), q0));
  } else q = [0, 1, 2, 3].map(c => q0[c] + (q1[c] - q0[c]) * a);
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  for (let c = 0; c < 4; c++) out[4 + c] = q[c] / l;
  return out;
}

// where the rest point X (world) of piece p is under pose (from poseAt)
export function placeAt(M, p, pose, X) {
  const q = [pose[4], pose[5], pose[6], pose[7]], r = qrot(q, [X[0] - M.X0[p * 3], X[1] - M.X0[p * 3 + 1], X[2] - M.X0[p * 3 + 2]]);
  return [pose[0] + r[0], pose[1] + r[1], pose[2] + r[2]];
}
