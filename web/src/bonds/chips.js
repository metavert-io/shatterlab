// A baked wall's pieces with their corners knocked off and their arrises spalled: chips cut from each piece at build, so a
// brick that tumbles past the camera has a broken outline, not a box's. Looks only: the bake's pieces, their masses and
// how they move are unchanged (a chip takes a few cubic centimetres from a brick's outline as drawn, nothing from the
// solver's).
//   chipPieces(list, breaks, xf, np, frameTime, frames, lengthAxis) -> the list with each piece's triangles cut, and per
//     vertex `chip` (vec4: xyz how far the vertex moves back to where it was before its chip, w the time (s) its chip
//     comes away) and `chipN` (vec4: xyz its normal's change back, w its freshness's change once cut). Every chip stands
//     uncut until then (the corner is whole while the wall is) and cut from then on: the material moves its vertices
//     (chipLocal below), so scrubbing costs nothing a frame.
//   chipLocal(TSL, uT) -> { position, normal, fresh } of the vertex in its piece, cut or uncut at the page's time
//
// Two kinds (sizes and counts chosen from photographs of demolition rubble, Poly Haven's brick_gravel among them:
// knocked corners and spalled arrises of one to four centimetres on most pieces):
//   - a corner: a plane cut across it (the piece stays convex), its normal the corner's outward direction turned up to
//     about 30 degrees at random, its depth 6 to 26 mm, one in three up to 1.8 times that, never as much as half way
//     along any edge from the corner. At most three to seven a piece, at about half the corners that come free;
//   - a spall: a dent in the middle of an edge 50 mm or longer, about 15 to 50 mm along it, reaching 0.8 to 1.5 times its
//     half length into each face and half to nine tenths of that deep, with four broken facets. One to three a piece,
//     one a face.
// A chip comes away when the first of the joints beside it opens in the bake (a corner on the wall's foot, top or ends,
// or inside a broken brick, when the piece's first joint does): a piece that never comes free is left whole. Its faces
// are a fresh break (the clay's inside, its mortar in the joint's band: wall.js).
const NA = 31;   // a vertex record: p3 n3 bb4 fresh joint steel buv2 rest3 tan3 fsz2 off3 chipT, nOff3 freshOff
const O = { p: 0, n: 3, bb: 6, fresh: 10, joint: 11, steel: 12, buv: 13, rest: 15, tan: 18, fsz: 21, off: 23, t: 26, nOff: 27, fOff: 30 };

function rng(seed) { let s = (seed * 2654435761 + 12345) >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

// one piece's triangles as vertex records, three a triangle
function records(g) {
  const n = g.position.length / 3, R = [];
  for (let v = 0; v < n; v++) {
    const r = new Float64Array(NA);
    for (let c = 0; c < 3; c++) { r[O.p + c] = g.position[v * 3 + c]; r[O.n + c] = g.normal[v * 3 + c]; r[O.rest + c] = g.rest[v * 3 + c]; r[O.tan + c] = g.tan[v * 3 + c]; }
    for (let c = 0; c < 4; c++) r[O.bb + c] = g.bb[v * 4 + c];
    r[O.fresh] = g.fresh[v]; r[O.joint] = g.joint[v]; r[O.steel] = g.steel ? g.steel[v] : 0;
    for (let c = 0; c < 2; c++) { r[O.buv + c] = g.buv[v * 2 + c]; r[O.fsz + c] = g.fsz[v * 2 + c]; }
    r[O.t] = -1;   // (nOff, fOff: 0)
    R.push(r);
  }
  return R;
}
const lerp = (a, b, t) => { const r = new Float64Array(NA); for (let i = 0; i < NA; i++) r[i] = a[i] + (b[i] - a[i]) * t; return r; };
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const key = (r, o = O.p) => `${Math.round(r[o] * 1e5)},${Math.round(r[o + 1] * 1e5)},${Math.round(r[o + 2] * 1e5)}`;

// cut one corner: keep f(p) = n.(p - V) + d <= 0. Returns the new records, or null when the cut would touch an earlier one
function cut(R, V, n, d, t, id, box, L) {
  const f = r => n[0] * (r[O.p] - V[0]) + n[1] * (r[O.p + 1] - V[1]) + n[2] * (r[O.p + 2] - V[2]) + d;
  for (const r of R) if (r[O.t] >= 0 && f(r) > -0.0005) return null;
  const out = [], cap = new Map();
  // (a new vertex where an edge crosses the plane: interpolated from the edge's ends in a fixed order, so the two
  // triangles beside an edge make the same point; it is the chip's, and goes back to the corner until the chip comes away)
  const at = (a, b) => {
    const [x, y] = key(a) < key(b) ? [a, b] : [b, a], fx = f(x), fy = f(y), r = lerp(x, y, fx / (fx - fy));
    for (let c = 0; c < 3; c++) r[O.off + c] = V[c] - r[O.p + c];
    r[O.t] = t;
    const k = key(r); if (!cap.has(k)) cap.set(k, r);
    return r;
  };
  for (let i = 0; i < R.length; i += 3) {
    const tri = [R[i], R[i + 1], R[i + 2]], fs = tri.map(f);
    if (fs.every(x => x <= 0)) { out.push(...tri); continue; }
    if (fs.every(x => x > 0)) continue;
    const poly = [];
    for (let k = 0; k < 3; k++) {
      const a = tri[k], b = tri[(k + 1) % 3], fa = fs[k], fb = fs[(k + 1) % 3];
      if (fa <= 0) poly.push(a);
      if ((fa <= 0) !== (fb <= 0)) poly.push(at(a, b));
    }
    for (let k = 1; k + 1 < poly.length; k++) out.push(poly[0], poly[k], poly[k + 1]);
  }
  // the cut's face: the crossing points in order round the plane's normal (outward), a fan
  const pts = [...cap.values()];
  if (pts.length < 3) return null;
  const u = norm(Math.abs(n[1]) < 0.9 ? cross(n, [0, 1, 0]) : cross(n, [1, 0, 0])), w = cross(n, u);
  const c0 = [0, 1, 2].map(c => pts.reduce((s, r) => s + r[O.p + c], 0) / pts.length);
  pts.sort((a, b) => Math.atan2(dot3(w, [a[0] - c0[0], a[1] - c0[1], a[2] - c0[2]]), dot3(u, [a[0] - c0[0], a[1] - c0[1], a[2] - c0[2]])) - Math.atan2(dot3(w, [b[0] - c0[0], b[1] - c0[1], b[2] - c0[2]]), dot3(u, [b[0] - c0[0], b[1] - c0[1], b[2] - c0[2]])));
  const along = Math.abs(n[L]) > 0.5, T = L === 2 ? 0 : 2;
  const ax = [0, 0, 0]; ax[along ? T : L] = 1;
  let tg = [ax[0] - dot3(ax, n) * n[0], ax[1] - dot3(ax, n) * n[1], ax[2] - dot3(ax, n) * n[2]];
  if (Math.hypot(...tg) < 0.2) tg = [-n[1] * n[0], 1 - n[1] * n[1], -n[1] * n[2]];
  tg = norm(tg);
  const face = pts.map(p => {
    const r = new Float64Array(p);
    for (let c = 0; c < 3; c++) { r[O.n + c] = n[c]; r[O.tan + c] = tg[c]; }
    // (its distances to its brick's box: a chip cuts through the joint's mortar to the clay inside, whichever way it faces)
    const y = r[O.rest + 1], z = r[O.rest + L];
    r[O.bb] = y - box.mn[1]; r[O.bb + 1] = box.mx[1] - y; r[O.bb + 2] = z - box.mn[L]; r[O.bb + 3] = box.mx[L] - z;
    r[O.fresh] = 1; r[O.joint] = 0; r[O.steel] = 0; r[O.buv] = 0; r[O.buv + 1] = 0;
    return r;
  });
  for (let k = 1; k + 1 < face.length; k++) out.push(face[0], face[k], face[k + 1]);
  return out;
}

// a spall in the middle of an edge: on each of the two faces beside it, a triangle reaching in from the edge (A1 A2 on
// the edge, its apex Q on the face) is drawn as two facets from M, the edge's point between them, and M is pushed in to
// Mc: a dent in the arris with four broken facets. The rest of each face is drawn again as a fan from Q (no new points
// anywhere else, so the faces round it still meet edge to edge). The facets turn back flat, and M back onto the edge,
// until t. One spall a face. Returns the new records, or null where the dent would not fit on its faces
function dent(R, E1, E2, M, Mc, faces, t) {
  const tris = faces.map(() => []), rest = [];
  for (let i = 0; i < R.length; i += 3) {
    const tn = [R[i][O.n], R[i][O.n + 1], R[i][O.n + 2]];
    const fi = faces.findIndex(F => dot3(F.n, tn) > 0.995 && Math.abs(dot3(F.n, [R[i][O.p] - E1[0], R[i][O.p + 1] - E1[1], R[i][O.p + 2] - E1[2]])) < 2e-5);
    if (fi < 0) rest.push(R[i], R[i + 1], R[i + 2]); else tris[fi].push([R[i], R[i + 1], R[i + 2]]);
  }
  const out = rest;
  for (let fi = 0; fi < faces.length; fi++) {
    const F = faces[fi], T = tris[fi];
    if (!T.length) return null;
    // (the face as it stands: convex, its corners in order round its normal)
    const uniq = new Map(); for (const tr of T) for (const r of tr) uniq.set(key(r), r);
    const pts = [...uniq.values()], c0 = [0, 1, 2].map(c => pts.reduce((s, r) => s + r[O.p + c], 0) / pts.length);
    const u = norm(cross(F.n, Math.abs(F.n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), w = cross(F.n, u);
    const ang = r => { const d = [r[O.p] - c0[0], r[O.p + 1] - c0[1], r[O.p + 2] - c0[2]]; return Math.atan2(dot3(w, d), dot3(u, d)); };
    pts.sort((a, b) => ang(a) - ang(b));
    const P = r => [r[O.p], r[O.p + 1], r[O.p + 2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    // the side the spall is on, and Q well inside the face (2 mm from every side)
    let i = -1;
    for (let k = 0; k < pts.length; k++) {
      const a = P(pts[k]), b = P(pts[(k + 1) % pts.length]), e = sub(b, a), l = Math.hypot(...e);
      const on = X => { const v = sub(X, a), s = dot3(v, e) / l; return s > 1e-4 && s < l - 1e-4 && Math.hypot(...cross(v, e)) / l < 2e-6; };
      if (on(E1) && on(E2)) i = k;
      if (dot3(F.n, cross(e, sub(F.Q, a))) / l < 0.002) return null;
    }
    if (i < 0) return null;
    const pa = P(pts[i]), [A1, A2] = Math.hypot(...sub(E1, pa)) < Math.hypot(...sub(E2, pa)) ? [E1, E2] : [E2, E1];
    // (a point's record on this face: interpolated in the face's triangle round it)
    const rec = X => {
      let best = null, bw = -1e9;
      for (const [a, b, c] of T) {
        const v0 = sub(P(b), P(a)), v1 = sub(P(c), P(a)), v2 = sub(X, P(a)), d00 = dot3(v0, v0), d01 = dot3(v0, v1), d11 = dot3(v1, v1), d20 = dot3(v2, v0), d21 = dot3(v2, v1), dn = d00 * d11 - d01 * d01;
        if (Math.abs(dn) < 1e-20) continue;
        const y = (d11 * d20 - d01 * d21) / dn, z = (d00 * d21 - d01 * d20) / dn, x = 1 - y - z, m = Math.min(x, y, z);
        if (m > bw) { bw = m; best = [a, b, c, x, y, z]; }
      }
      const [a, b, c, x, y, z] = best, r = new Float64Array(NA);
      for (let k = 0; k < NA; k++) r[k] = a[k] * x + b[k] * y + c[k] * z;
      for (let k = 0; k < 3; k++) r[O.p + k] = X[k];
      r[O.t] = -1;
      return r;
    };
    const q = rec(F.Q), r1 = rec(A1), r2 = rec(A2), chain = [r2];
    for (let k = 1; k <= pts.length; k++) chain.push(pts[(i + k) % pts.length]);
    chain.push(r1);
    for (let k = 0; k + 1 < chain.length; k++) out.push(new Float64Array(q), new Float64Array(chain[k]), new Float64Array(chain[k + 1]));
    const m = rec(M);
    for (let c = 0; c < 3; c++) { m[O.p + c] = Mc[c]; m[O.off + c] = M[c] - Mc[c]; }
    // (its inside a fresh break once the spall comes away)
    m[O.fOff] = 1 - m[O.fresh];
    for (const tri of [[r1, m, q], [m, r2, q]].map(tr => tr.map(r => new Float64Array(r)))) {
      const [p, q2, s] = tri, tn = norm(cross(sub(P(q2), P(p)), sub(P(s), P(p))));
      for (const r of tri) { for (let c = 0; c < 3; c++) { r[O.n + c] = tn[c]; r[O.nOff + c] = F.n[c] - tn[c]; } r[O.t] = t; }
      out.push(...tri);
    }
  }
  return out;
}

export function chipPieces(list, breaks, xf, np, frameTime, frames, lengthAxis = 2) {
  const L = lengthAxis === 2 ? 2 : 0, T = breaks?.texture.image.data;
  let chips = 0;
  const outList = list.map((g, k) => {
    if (!g.rest || (g.steel && g.steel.some(x => x > 0.5))) return g;
    // the first of its joints with another brick to open (a piece that only moves with the wall round it is not free)
    let first = 1e9; if (T) for (let s = 0; s < 4; s++) if (breaks.has[k * 4 + s]) first = Math.min(first, T[k * 4 + s]);
    if (first > 1e8) return g;
    let R = records(g);
    // its brick's box where it stood (from the distances the bake gives on its faces), in the rest frame
    const box = { mn: [0, 1e9, 0], mx: [0, -1e9, 0] }; box.mn[L] = 1e9; box.mx[L] = -1e9;
    for (const r of R) {
      if (Math.abs(r[O.n + 1]) <= 0.5) { box.mn[1] = Math.min(box.mn[1], r[O.rest + 1] - r[O.bb]); box.mx[1] = Math.max(box.mx[1], r[O.rest + 1] + r[O.bb + 1]); }
      if (Math.abs(r[O.n + L]) <= 0.5) { box.mn[L] = Math.min(box.mn[L], r[O.rest + L] - r[O.bb + 2]); box.mx[L] = Math.max(box.mx[L], r[O.rest + L] + r[O.bb + 3]); }
    }
    if (box.mn[1] > box.mx[1] || box.mn[L] > box.mx[L]) return g;
    const off = [0, 1, 2].map(c => R[0][O.rest + c] - R[0][O.p + c]);
    // its corners: points where three or more of its faces meet
    const at = new Map();
    for (const r of R) { const kk = key(r); let e = at.get(kk); if (!e) at.set(kk, e = { p: [r[O.p], r[O.p + 1], r[O.p + 2]], ns: [] }); const nn = [r[O.n], r[O.n + 1], r[O.n + 2]]; if (!e.ns.some(m => dot3(m, nn) > 0.995)) e.ns.push(nn); }
    const pts = [...at.values()], corners = pts.filter(e => e.ns.length >= 3);
    const rnd = rng(k * 7919 + 17), want = 3 + Math.floor(rnd() * 5);
    for (let i = corners.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [corners[i], corners[j]] = [corners[j], corners[i]]; }
    let made = 0;
    // when a point on the piece comes away: the first of the joints beside it to open; on the wall's foot, top or ends,
    // or inside a broken brick, when the piece's first joint does
    const freeAt = p => {
      const rp = [p[0] + off[0], p[1] + off[1], p[2] + off[2]], side = [];
      if (Math.abs(rp[1] - box.mn[1]) < 0.0015) side.push(0); if (Math.abs(rp[1] - box.mx[1]) < 0.0015) side.push(1);
      if (Math.abs(rp[L] - box.mn[L]) < 0.0015) side.push(2); if (Math.abs(rp[L] - box.mx[L]) < 0.0015) side.push(3);
      const beside = side.filter(s => breaks.has[k * 4 + s]);
      let tc = beside.length ? 1e9 : first; for (const s of beside) tc = Math.min(tc, T[k * 4 + s]);
      return tc;
    };
    // spalls along its longer edges (the edges: corners that share two faces), one an edge at most, before the corners
    const edges = [];
    for (let i = 0; i < corners.length; i++) for (let j = i + 1; j < corners.length; j++) {
      const sh = corners[i].ns.filter(a => corners[j].ns.some(b => dot3(a, b) > 0.995));
      const len = Math.hypot(corners[j].p[0] - corners[i].p[0], corners[j].p[1] - corners[i].p[1], corners[j].p[2] - corners[i].p[2]);
      if (sh.length >= 2 && len > 0.05) edges.push({ a: corners[i].p, b: corners[j].p, ns: sh.slice(0, 2), len });
    }
    for (let i = edges.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [edges[i], edges[j]] = [edges[j], edges[i]]; }
    const dents = 1 + Math.floor(rnd() * 3), dented = [];
    for (const E of edges) {
      if (made >= dents) break;
      if (E.ns.some(n => dented.some(m => dot3(m, n) > 0.995))) continue;
      const e = [(E.b[0] - E.a[0]) / E.len, (E.b[1] - E.a[1]) / E.len, (E.b[2] - E.a[2]) / E.len], s0 = E.len * (0.3 + rnd() * 0.4);
      const hw = Math.min(E.len * 0.2, 0.008 + rnd() * 0.012), at = s => [E.a[0] + e[0] * s, E.a[1] + e[1] * s, E.a[2] + e[2] * s];
      const E1 = at(s0 - hw * (0.7 + rnd() * 0.6)), E2 = at(s0 + hw * (0.7 + rnd() * 0.6)), M = at(s0);
      const tc = freeAt(M); if (tc > 1e8 || rnd() < 0.2) continue;
      // (each face's apex: in from the edge across the face, 0.7 to 1.4 times the half width)
      const faces = E.ns.map(n => { let d = cross(n, e); const o = E.ns.find(m => m !== n); if (dot3(d, o) > 0) d = d.map(x => -x); const r = hw * (0.8 + rnd() * 0.7), q = at(s0 + (rnd() - 0.5) * hw * 0.6); return { n, Q: [q[0] + d[0] * r, q[1] + d[1] * r, q[2] + d[2] * r], r }; });
      const b = norm([E.ns[0][0] + E.ns[1][0], E.ns[0][1] + E.ns[1][1], E.ns[0][2] + E.ns[1][2]]), dp = Math.min(faces[0].r, faces[1].r) * (0.5 + rnd() * 0.4), sl = (rnd() - 0.5) * hw * 0.5;
      const Mc = [M[0] - b[0] * dp + e[0] * sl, M[1] - b[1] * dp + e[1] * sl, M[2] - b[2] * dp + e[2] * sl];
      const next = dent(R, E1, E2, M, Mc, faces, tc);
      if (next) { R = next; made++; dented.push(...E.ns); }
    }
    const spalls = made;
    for (const C of corners) {
      if (made - spalls >= want) break;
      if (made >= want) break;
      // (about half the corners that come free chip)
      const tc = freeAt(C.p);
      if (tc > 1e8 || rnd() < 0.45) continue;
      const n0 = norm(C.ns.reduce((s, m) => [s[0] + m[0], s[1] + m[1], s[2] + m[2]], [0, 0, 0]));
      let n = null, room = 0;
      for (let tries = 0; tries < 4 && !n; tries++) {
        const tilt = 0.6 * (1 - tries / 4), q = norm([n0[0] + (rnd() - 0.5) * 2 * tilt, n0[1] + (rnd() - 0.5) * 2 * tilt, n0[2] + (rnd() - 0.5) * 2 * tilt]);
        // (the corner must stand alone furthest out along the cut's normal; the cut goes under half way to its nearest neighbour)
        let h = 1e9; for (const e of pts) if (e !== C) h = Math.min(h, dot3(q, [C.p[0] - e.p[0], C.p[1] - e.p[1], C.p[2] - e.p[2]]));
        if (h > 0.004) { n = q; room = h * 0.45; }
      }
      if (!n) continue;
      const d = Math.min(room, (0.006 + rnd() * rnd() * 0.02) * (rnd() < 0.35 ? 1.8 : 1));
      if (d < 0.0015) continue;
      const next = cut(R, C.p, n, d, tc, made, box, L);
      if (next) { R = next; made++; }
    }
    if (!made) return g;
    chips += made;
    const nv = R.length, o = { ...g, position: new Float32Array(nv * 3), normal: new Float32Array(nv * 3), bb: new Float32Array(nv * 4), fresh: new Float32Array(nv), joint: new Float32Array(nv), steel: g.steel ? new Float32Array(nv) : null, buv: new Float32Array(nv * 2), rest: new Float32Array(nv * 3), tan: new Float32Array(nv * 3), fsz: new Float32Array(nv * 2), chip: new Float32Array(nv * 4), chipN: new Float32Array(nv * 4) };
    R.forEach((r, v) => {
      for (let c = 0; c < 3; c++) { o.position[v * 3 + c] = r[O.p + c]; o.normal[v * 3 + c] = r[O.n + c]; o.rest[v * 3 + c] = r[O.rest + c]; o.tan[v * 3 + c] = r[O.tan + c]; o.chip[v * 4 + c] = r[O.t] >= 0 ? r[O.off + c] : 0; o.chipN[v * 4 + c] = r[O.t] >= 0 ? r[O.nOff + c] : 0; }
      o.chipN[v * 4 + 3] = r[O.t] >= 0 ? r[O.fOff] : 0;
      for (let c = 0; c < 4; c++) o.bb[v * 4 + c] = r[O.bb + c];
      o.fresh[v] = r[O.fresh]; o.joint[v] = r[O.joint]; if (o.steel) o.steel[v] = r[O.steel];
      for (let c = 0; c < 2; c++) { o.buv[v * 2 + c] = r[O.buv + c]; o.fsz[v * 2 + c] = r[O.fsz + c]; }
      o.chip[v * 4 + 3] = r[O.t] >= 0 ? r[O.t] : 0;
    });
    return o;
  });
  outList.chips = chips;
  return outList;
}

// the vertex's place in its piece, its normal and how fresh a break it is: back at the uncut corner, the face's own normal
// and freshness, until its chip comes away (within a millisecond)
export function chipLocal(TSL, uT) {
  const { attribute, smoothstep, positionLocal, normalLocal, normalize, float } = TSL, c = attribute('chip', 'vec4'), cn = attribute('chipN', 'vec4');
  const s = smoothstep(c.w, c.w.add(0.001), uT), un = float(1).sub(s);
  return { position: positionLocal.add(c.xyz.mul(un)), normal: normalize(normalLocal.add(cn.xyz.mul(un))), fresh: attribute('fresh', 'float').add(cn.w.mul(s)) };
}
