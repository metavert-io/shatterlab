// SOLIDS' baked pieces' motion checked as the page shows it: each piece's centre and its farthest vertex, placed by the
// player's own functions (web/src/solids/xf.js) at every displayed frame of a 60 fps playback, at the tour's rates (from
// 1/1000 to real time) and across every boundary (the first crack, the MPM frames, the hand-off, the rigid frames, each
// piece coming to rest).
//   - no jump: between displayed frames no point moves further than its piece's own motion allows: 1.25 x (the speed of its
//     centre between the kept frames either side, plus its spin times the point's distance from the centre) x the frame's
//     sim time, plus 0.05 mm;
//   - on its path: each piece's centre within 0.1 mm of the straight line between its centres at the kept frames either
//     side (the frames themselves are what the solvers computed; between them a straight line is all that is known);
//   - bending pieces (wood, clay) over the MPM frames: each vertex (every seventh) within 0.1 mm of the straight line
//     between its places at the kept frames either side (format 3's player turned the piece between frames but kept one
//     frame's bend, so a splinter whose fit turned fast flickered);
//   - still at rest: a piece that has settled (every later kept frame within 1 mm of where it ends) moves under 0.1 mm a
//     displayed frame.
//   node tools/solids/motion-check.mjs [--data web/public/data/solids] [--only plate,ice] [--old] [--json]
// --old plays a format-3 bake the way the format-3 player did (the world origin's place lerped, the rotation nlerped), to
// show what was wrong.
import { readFileSync, existsSync } from 'node:fs';
import { decodeMotion, frameAt, poseAt, placeAt, qrot, STRIDE, mpmStep } from '../../web/src/solids/xf.js';

const FILES = { mesh_rest: Float32Array, mesh_piece: Uint16Array, xf: Int16Array, xf_box: Float32Array, piece_rest: Float32Array, resid: Int8Array, resid_scale: Float32Array };
export function loadDir(dir) {
  const m = JSON.parse(readFileSync(dir + '/meta.json', 'utf8')), d = {};
  for (const [k, T] of Object.entries(FILES)) { const f = dir + '/' + k; if (!existsSync(f)) continue; const b = readFileSync(f); d[k] = new T(b.buffer, b.byteOffset, b.byteLength / T.BYTES_PER_ELEMENT); }
  return { m, d };
}

// the format-3 player's pose (for --old): t (the origin's place) lerped, the rotation nlerped, x = t + R X
function oldPose(m, d, fr, p) {
  const P = m.pieces, FT = m.frames + m.framesRigid, B = m.xfBox, X = d.xf;
  const k0 = Math.max(0, Math.min(FT - 1, Math.floor(fr))), k1 = Math.min(FT - 1, k0 + 1), a = fr - k0, r = m.restFrom[p] ?? FT;
  const o0 = (Math.min(k0, r) * P + p) * 8, o1 = (Math.min(k1, r) * P + p) * 8, t = [], q = [];
  for (let c = 0; c < 3; c++) { const s = (B.max[c] - B.min[c]) / 65535, x0 = (X[o0 + c] + 32768) * s + B.min[c], x1 = (X[o1 + c] + 32768) * s + B.min[c]; t.push(x0 + (x1 - x0) * a); }
  let dot = 0; for (let c = 0; c < 4; c++) dot += X[o0 + 4 + c] * X[o1 + 4 + c];
  const sg = dot < 0 ? -1 : 1; for (let c = 0; c < 4; c++) q.push(X[o0 + 4 + c] + (sg * X[o1 + 4 + c] - X[o0 + 4 + c]) * a);
  const l = Math.hypot(...q) || 1; return { t, q: q.map(x => x / l), s: (a < 0.5 ? X[o0 + 3] : X[o1 + 3]) / 32767 };
}

// the playbacks checked: [speed (sim s per real s), how long after the first contact]
const RATES = [[1 / 1000, 0.012], [1 / 300, 0.03], [1 / 100, 0.15], [1 / 60, 0.3], [1 / 20, 9], [1 / 4, 9], [1, 9]];

export function checkMotion(m, d, { old = false } = {}) {
  const M = decodeMotion(m, d), P = m.solidPieces, NP = M.P, F = M.F, FT = M.FT, out = { station: m.station, format: m.format, old, frames: 0, jumps: 0, worstJump: null, restSteps: 0, worstRest: null, byPhase: {}, offPath: 0, worstOff: null };
  // each piece's rest centre and farthest vertex (world, rest)
  const pts = p => [[M.X0[p * 3], M.X0[p * 3 + 1], M.X0[p * 3 + 2]], M.far[p] < 0 ? null : [d.mesh_rest[M.far[p] * 3], d.mesh_rest[M.far[p] * 3 + 1], d.mesh_rest[M.far[p] * 3 + 2]]];
  // the kept frames' own motion: centre speed and spin over each interval (from the decoded centres and rotations)
  const dtOf = k => (k + 1 < m.frames ? mpmStep(m, k) : k + 1 === m.frames ? 1e-9 : 1 / m.fpsRigid);
  const speed = new Float32Array(FT * P), spin = new Float32Array(FT * P);
  for (let k = 0; k + 1 < FT; k++) for (let p = 0; p < P; p++) {
    const a = (k * NP + p) * STRIDE, b = ((k + 1) * NP + p) * STRIDE, dt = dtOf(k);
    if (dt < 1e-6) continue;
    speed[k * P + p] = Math.hypot(F[b] - F[a], F[b + 1] - F[a + 1], F[b + 2] - F[a + 2]) / dt;
    const dot = Math.abs(F[a + 4] * F[b + 4] + F[a + 5] * F[b + 5] + F[a + 6] * F[b + 6] + F[a + 7] * F[b + 7]);
    const chord = 2 * Math.acos(Math.min(1, dot)) / dt, w0 = Math.hypot(F[a + 8], F[a + 9], F[a + 10]), w1 = Math.hypot(F[b + 8], F[b + 9], F[b + 10]);
    spin[k * P + p] = Math.max(chord, w0, w1);
  }
  // settled from: the first kept frame from which every later one is within 1 mm of where the piece ends, no earlier than
  // the first after the hand-off (as the bake's restFrom: a piece stopped dead at the hand-off, a splinter wedged in the
  // gripped board's crack, still moves from its last MPM pose to its first rigid one)
  const settled = new Int32Array(P).fill(FT);
  for (let p = 0; p < P; p++) {
    const [c0, rim] = pts(p), e = ((FT - 1) * NP + p) * STRIDE, end = [F[e], F[e + 1], F[e + 2]], qe = [F[e + 4], F[e + 5], F[e + 6], F[e + 7]];
    const rimEnd = rim ? qrot(qe, rim.map((x, c) => x - c0[c])) : [0, 0, 0];
    let k = FT - 1;
    while (k > m.frames + 1) {
      const g = ((k - 1) * NP + p) * STRIDE, q = [F[g + 4], F[g + 5], F[g + 6], F[g + 7]], rr = rim ? qrot(q, rim.map((x, c) => x - c0[c])) : [0, 0, 0];
      const dc = Math.hypot(F[g] - end[0], F[g + 1] - end[1], F[g + 2] - end[2]), dr = Math.hypot(F[g] + rr[0] - end[0] - rimEnd[0], F[g + 1] + rr[1] - end[1] - rimEnd[1], F[g + 2] + rr[2] - end[2] - rimEnd[2]);
      if (dc > 1e-3 || dr > 1e-3) break;
      k--;
    }
    settled[p] = k;
  }
  const pose = new Array(8);
  const place = (fr, p, X) => {
    if (old) { const o = oldPose(m, d, fr, p), r = qrot(o.q, X); return { x: [o.t[0] + r[0], o.t[1] + r[1], o.t[2] + r[2]], s: o.s }; }
    poseAt(M, m, fr, p, pose); return { x: placeAt(M, p, pose, X), s: pose[3] };
  };
  const phase = (f0, f1) => (f0 < m.frames - 1 && f1 <= m.frames - 1 ? 'mpm' : f0 <= m.frames - 1 && f1 > m.frames - 1 ? 'hand-off' : 'rigid');
  for (const [rate, span] of RATES) {
    const dtd = rate / 60, t0 = m.tContact - 2 * dtd, t1 = Math.min(m.duration, m.tContact + span);
    let prev = null;
    for (let t = t0; t <= t1; t += dtd) {
      const fr = frameAt(m, t);
      if (fr < 0) { prev = null; continue; }
      const cur = [];
      for (let p = 0; p < P; p++) {
        const [c0, rim] = pts(p), a = place(fr, p, c0), b = rim ? place(fr, p, rim) : a; cur.push([a.x, b.x, a.s > 0.5]);
        if (a.s < 0.5) continue;
        // (the straight line between the kept frames' centres, held from where it came to rest as the player holds it)
        const r = m.restFrom[p] ?? FT; let k0 = Math.min(FT - 1, Math.floor(fr)), u = fr - k0; if (k0 >= r) { k0 = r; u = 0; }
        const k1 = Math.min(FT - 1, k0 + 1), g0 = (k0 * NP + p) * STRIDE, g1 = (k1 * NP + p) * STRIDE;
        const off = Math.hypot(...[0, 1, 2].map(c => a.x[c] - (F[g0 + c] + (F[g1 + c] - F[g0 + c]) * u)));
        if (off > 1e-4) { out.offPath++; if (!out.worstOff || off > out.worstOff.mm / 1000) out.worstOff = { mm: +(off * 1000).toFixed(2), piece: p, rate: `1/${Math.round(1 / rate)}`, t: +t.toFixed(6), frame: +fr.toFixed(2) }; }
      }
      if (prev) {
        out.frames++;
        const f0 = prev.fr, f1 = fr, ka = Math.max(0, Math.floor(Math.min(f0, f1)) - 1), kb = Math.min(FT - 2, Math.ceil(Math.max(f0, f1)));
        for (let p = 0; p < P; p++) {
          if (!cur[p][2] || !prev.cur[p][2]) continue;
          let v = 0, w = 0; for (let k = ka; k <= kb; k++) { v = Math.max(v, speed[k * P + p]); w = Math.max(w, spin[k * P + p]); }
          const dts = t - prev.t, rho = M.rad[p];
          const dc = Math.hypot(...cur[p][0].map((x, c) => x - prev.cur[p][0][c])), dr = Math.hypot(...cur[p][1].map((x, c) => x - prev.cur[p][1][c]));
          const allowC = 1.25 * v * dts + 5e-5, allowR = 1.25 * (v + w * rho) * dts + 5e-5, ratio = Math.max(dc / allowC, dr / allowR);
          if (ratio > 1) {
            out.jumps++; const ph = phase(f0, f1); out.byPhase[ph] = (out.byPhase[ph] ?? 0) + 1;
            if (!out.worstJump || ratio > out.worstJump.ratio) out.worstJump = { ratio: +ratio.toFixed(1), piece: p, rate: `1/${Math.round(1 / rate)}`, t: +t.toFixed(6), frame: +f1.toFixed(2), phase: ph, moved_mm: +(Math.max(dc, dr) * 1000).toFixed(2), allowed_mm: +(Math.max(allowC, allowR) * 1000).toFixed(3) };
          }
          if (Math.min(f0, f1) >= settled[p]) {
            const step = Math.max(dc, dr);
            if (step > 1e-4) { out.restSteps++; if (!out.worstRest || step > out.worstRest.mm / 1000) out.worstRest = { mm: +(step * 1000).toFixed(3), piece: p, rate: `1/${Math.round(1 / rate)}`, t: +t.toFixed(5), frame: +f1.toFixed(2), settledFrom: settled[p] }; }
          }
        }
      }
      prev = { t, fr, cur };
    }
  }
  out.settled = Array.from(settled).filter(k => k < FT - 1).length;
  // bending vertices over the MPM frames: the page's place (format 4: on the line between the two frames' places, the
  // shader's blend; the old player: the pose interpolated, the nearest frame's bend) against that line
  out.bendOff = 0; out.worstBend = null;
  const ND = m.bending?.vertices ?? 0;
  if (ND && d.resid) {
    const rAt = (k, v) => [0, 1, 2].map(c => d.resid[(k * ND + v) * 3 + c] / 127 * d.resid_scale[k]);
    const placeV = (fr, k, v) => {
      const p = d.mesh_piece[v], r = rAt(k, v), X = [0, 1, 2].map(c => d.mesh_rest[v * 3 + c] + r[c]);
      if (old) { const o = oldPose(m, d, fr, p), y = qrot(o.q, X); return [o.t[0] + y[0], o.t[1] + y[1], o.t[2] + y[2]]; }
      poseAt(M, m, fr, p, pose); return placeAt(M, p, pose, X);
    };
    for (let k = 0; k + 1 < m.frames - 1; k++) for (let v = 0; v < ND; v += 7) {
      const x0 = placeV(k, k, v), x1 = placeV(k + 1, k + 1, v);
      for (const a of [0.25, 0.5, 0.75]) {
        const x = old ? placeV(k + a, Math.round(k + a), v) : [0, 1, 2].map(c => x0[c] + (x1[c] - x0[c]) * a);
        const e = Math.hypot(...[0, 1, 2].map(c => x[c] - (x0[c] + (x1[c] - x0[c]) * a)));
        if (e > 1e-4) { out.bendOff++; if (!out.worstBend || e > out.worstBend.mm / 1000) out.worstBend = { mm: +(e * 1000).toFixed(2), vertex: v, piece: d.mesh_piece[v], frame: +(k + a).toFixed(2) }; }
      }
    }
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2), opt = k => { const i = a.indexOf('--' + k); return i < 0 ? null : a[i + 1]; };
  const base = opt('data') ?? new URL('../../web/public/data/solids', import.meta.url).pathname, only = opt('only')?.split(',');
  const ids = only ?? ['plate', 'ice', 'wood-side', 'wood-end', 'brick', 'concrete'];
  let bad = 0;
  for (const id of ids) {
    if (!existsSync(`${base}/${id}/meta.json`)) { console.log(`${id}: not baked`); continue; }
    const { m, d } = loadDir(`${base}/${id}`), r = checkMotion(m, d, { old: a.includes('--old') });
    if (r.jumps || r.restSteps || r.offPath || r.bendOff) bad++;
    console.log(a.includes('--json') ? JSON.stringify(r) : `${id} (format ${r.format}${r.old ? ', the old player' : ''}): ${r.frames} displayed frames; ${r.jumps} jumps ${JSON.stringify(r.byPhase)}${r.worstJump ? ' worst ' + JSON.stringify(r.worstJump) : ''}; ${r.offPath} off their path${r.worstOff ? ' worst ' + JSON.stringify(r.worstOff) : ''}; ${r.bendOff} bending vertices off their line${r.worstBend ? ' worst ' + JSON.stringify(r.worstBend) : ''}; at rest ${r.settled} pieces, ${r.restSteps} steps over 0.1 mm${r.worstRest ? ' worst ' + JSON.stringify(r.worstRest) : ''}`);
  }
  process.exit(bad ? 1 : 0);
}
