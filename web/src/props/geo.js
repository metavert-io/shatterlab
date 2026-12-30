// Hard-surface geometry for the props: every edge rounded, never razor-sharp. Each builder returns an indexed
// THREE.BufferGeometry with position, normal and uv (uv in metres: u along the outline or round the axis, v along the
// length), the three attributes set.js's merge keeps.
//
// The edges are rounded the way Daedala's bevel op rounds them (docs/reference.md, "bevel"): a quarter-circle profile of
// radius `bevel` tangent to both faces, `seg` faces across it, and where three rounded edges meet a sphere's octant (a
// rounded box's corner). The op runs in Node (its geometry module reads Node's Buffer), so the page builds the same
// profile itself: tools/props/check-geo.mjs cooks Daedala's bevel on the same boxes and compares (areas within 0.05 %,
// volumes within 0.01 %, at 2 and 3 segments).
//
//   outline(pts, radii, { seg })           a closed 2-D outline (counter-clockwise) with each corner filleted: { p, n }
//   extrude(outline, depth, { bevel, seg, holes, axis })   the outline extruded along z (0..depth), both ends' edges
//                                           rounded over `bevel`; holes: outlines cut through (bolt holes)
//   rbox(w, h, d, { r, seg })              a box centred on the origin, all twelve edges rounded over r
//   lathe(profile, { sides, seg, axis })   a profile [[radius, y, fillet?], ...] turned round y; each corner rounded over
//                                           its fillet (0: a sharp corner, split normals)
//   iBeam(h, b, tw, tf, root, length, { axis })   a rolled I-section (flanges b wide, tf thick; web tw; root fillets)
//   hexPrism(across, height, { bevel, seg }) a hex head or nut, corners rounded, top and bottom edges rounded over seg
//                                           faces (0: a plain prism, for a socket's recess)
//   sidesFor(r, tol)                      how many sides a turned part of radius r takes for its outline to stay within
//                                           tol of the circle (0.6 mm: under a pixel in the closest shots), 8 to 48, even
//   tube(points, radius, { sides, steps, closed }) a round tube along a smooth curve through points
//   helix(radius, wire, pitch, turns, { sides }) a coiled cord along y from 0 to pitch x turns
//   wrapY(sticker, R)                     a flat sticker bent round a cylinder about y
//   Batch: add(geometry, material, matrix, { cast }) ... build(group) merges by material into one mesh each, or two: the
//     parts that cast shadows and the small ones that don't (under 4 cm across, or a material marked userData.noCast,
//     unless cast says otherwise: a part that small makes a few texels of the key's shadow map, blurred by its filter,
//     while every caster's triangles are drawn twice)
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

let T = null;   // THREE, set by use()
export const use = THREE => { T = THREE; };
export const three = () => T;

const TAU = Math.PI * 2;
const norm2 = (x, y) => { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; };

// One corner p between a and b rounded over r (seg segments a quarter turn): points along the arc with the profile's
// normal (the direction of travel turned clockwise: outward on a counter-clockwise outline, away from the axis on a lathe
// profile running up). r 0: the corner itself, its two sides' normals given (split: two points).
function fillet2(a, p, b, r, seg, split) {
  const din = norm2(p[0] - a[0], p[1] - a[1]), dout = norm2(b[0] - p[0], b[1] - p[1]);
  const nin = [din[1], -din[0]], nout = [dout[1], -dout[0]];
  const turn = Math.acos(Math.max(-1, Math.min(1, din[0] * dout[0] + din[1] * dout[1])));
  if (turn < 1e-4) return [{ p: [p[0], p[1]], n: nin }];
  if (!(r > 0)) return split ? [{ p: [p[0], p[1]], n: nin }, { p: [p[0], p[1]], n: nout }] : [{ p: [p[0], p[1]], n: norm2(nin[0] + nout[0], nin[1] + nout[1]), sharp: true, nin, nout }];
  const th = Math.PI - turn, la = Math.hypot(p[0] - a[0], p[1] - a[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
  const t = Math.min(r / Math.tan(th / 2), la * 0.5, lb * 0.5), rr = t * Math.tan(th / 2);
  const A = [p[0] - din[0] * t, p[1] - din[1] * t], B = [p[0] + dout[0] * t, p[1] + dout[1] * t];
  const bis = norm2(dout[0] - din[0], dout[1] - din[1]), dc = rr / Math.sin(th / 2), c = [p[0] + bis[0] * dc, p[1] + bis[1] * dc];
  const u0 = norm2(A[0] - c[0], A[1] - c[1]), u1 = norm2(B[0] - c[0], B[1] - c[1]);
  const k = Math.max(1, Math.ceil(seg * turn / (Math.PI / 2))), out = [];
  for (let j = 0; j <= k; j++) { const u = slerp2(u0, u1, j / k); out.push({ p: [c[0] + u[0] * rr, c[1] + u[1] * rr], n: slerp2(nin, nout, j / k) }); }
  return out;
}
// a closed outline through pts (counter-clockwise), each corner filleted over radii[i] (a number for all), seg segments a
// quarter turn; returns points with their outward unit normals
export function outline(pts, radii = 0, { seg = 3 } = {}) {
  const n = pts.length, out = [];
  for (let i = 0; i < n; i++) out.push(...fillet2(pts[(i - 1 + n) % n], pts[i], pts[(i + 1) % n], Array.isArray(radii) ? radii[i] : radii, seg, false));
  return out;
}
function slerp2(a, b, f) {
  const a0 = Math.atan2(a[1], a[0]); let d = Math.atan2(b[1], b[0]) - a0;
  while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU;
  return [Math.cos(a0 + d * f), Math.sin(a0 + d * f)];
}
// an outline's offset direction at each point: moving point i by -m * d moves both its edges in by d (the miter)
function miters(O) {
  const n = O.length;
  return O.map((o, i) => {
    if (o.sharp) { const s = 1 + o.nin[0] * o.nout[0] + o.nin[1] * o.nout[1]; return [(o.nin[0] + o.nout[0]) / s, (o.nin[1] + o.nout[1]) / s]; }
    void n; return o.n;
  });
}
export const sidesFor = (r, tol = 0.0006) => { const n = Math.ceil(Math.PI / Math.acos(Math.max(-1, 1 - tol / Math.max(r, 1e-6)))); return Math.min(48, Math.max(8, n + (n & 1))); };
export const rect = (w, h) => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
export const circle = (r, n = 24, at = [0, 0]) => Array.from({ length: n }, (_, i) => ({ p: [at[0] + r * Math.cos(TAU * i / n), at[1] + r * Math.sin(TAU * i / n)], n: [Math.cos(TAU * i / n), Math.sin(TAU * i / n)] }));

// The outline extruded from z = 0 to z = depth, the edges at both ends rounded over `bevel` (seg faces), caps flat.
// holes: outlines (counter-clockwise; turned inside out here) cut through, their rims rounded too.
export function extrude(O, depth, { bevel = 0.002, seg = 2, holes = [], axis = 'z' } = {}) {
  const e = Math.max(0, Math.min(bevel, depth / 2 * 0.98)), pos = [], nrm = [], uv = [], idx = [];
  const loops = [{ O, sign: 1 }, ...holes.map(H => ({ O: H, sign: -1 }))];
  const capRings = [[], []];
  for (const { O: L, sign } of loops) {
    const M = miters(L), n = L.length, s = [0];
    for (let i = 1; i <= n; i++) s.push(s[i - 1] + Math.hypot(L[i % n].p[0] - L[i - 1].p[0], L[i % n].p[1] - L[i - 1].p[1]));
    // rings: front bevel (phi 0..90 deg), back bevel (90..180)
    const rings = [];
    const ks = e > 0 ? seg : 0;
    for (let k = 0; k <= ks; k++) { const phi = ks ? (k / ks) * Math.PI / 2 : Math.PI / 2; rings.push({ d: e * (1 - Math.sin(phi)), z: e * (1 - Math.cos(phi)), nz: -Math.cos(phi), nr: Math.sin(phi) }); }
    for (let k = ks; k >= 0; k--) { const phi = ks ? (k / ks) * Math.PI / 2 : Math.PI / 2; rings.push({ d: e * (1 - Math.sin(phi)), z: depth - e * (1 - Math.cos(phi)), nz: Math.cos(phi), nr: Math.sin(phi) }); }
    const base = pos.length / 3;
    // a hole's wall faces inward: its outline's normals turned round, the offset into the hole's side of the material
    for (const R of rings) for (let i = 0; i <= n; i++) {
      const o = L[i % n], m = M[i % n], d = R.d * sign;
      pos.push(o.p[0] - m[0] * d, o.p[1] - m[1] * d, R.z);
      nrm.push(o.n[0] * R.nr * sign, o.n[1] * R.nr * sign, R.nz);
      uv.push(s[i], R.z);
    }
    const row = n + 1;
    for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < n; i++) {
      const a = base + r * row + i, b = a + 1, c = a + row, d = c + 1;
      if (sign > 0) idx.push(a, b, d, a, d, c); else idx.push(a, d, b, a, c, d);
    }
    capRings[0].push({ ring: L.map((o, i) => [o.p[0] - M[i][0] * e * sign, o.p[1] - M[i][1] * e * sign]), sign });
  }
  // the caps: earcut over the outline and its holes, at z = 0 (facing -z) and z = depth (facing +z)
  const outer = capRings[0][0].ring, hs = capRings[0].slice(1).map(c => c.ring);
  const tris = T.ShapeUtils.triangulateShape(outer.map(p => new T.Vector2(p[0], p[1])), hs.map(h => h.map(p => new T.Vector2(p[0], p[1]))));
  const flat = [...outer, ...hs.flat()];
  for (const [z, nz] of [[0, -1], [depth, 1]]) {
    const b = pos.length / 3;
    for (const p of flat) { pos.push(p[0], p[1], z); nrm.push(0, 0, nz); uv.push(p[0], p[1]); }
    for (const t of tris) {
      const p0 = flat[t[0]], p1 = flat[t[1]], p2 = flat[t[2]], ccw = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0]) > 0;
      if (ccw === nz > 0) idx.push(b + t[0], b + t[1], b + t[2]); else idx.push(b + t[0], b + t[2], b + t[1]);
    }
  }
  const g = geometry(pos, nrm, uv, idx);
  return toAxis(g, axis);
}

// a box centred on the origin, every edge rounded over r (seg faces), corners spherical
export function rbox(w, h, d, { r = 0.003, seg = 2 } = {}) {
  r = Math.min(r, w / 2 * 0.98, h / 2 * 0.98, d / 2 * 0.98);
  const g = extrude(outline(rect(w, h), r * 1.002, { seg }), d, { bevel: r, seg });
  g.translate(0, 0, -d / 2); return g;
}

// A profile [[radius, y, fillet], ...] (y up the axis, radius out from it) turned round y. Each corner is rounded over its
// fillet; a corner with 0 stays sharp (its two sides' normals split). Ends at radius 0 close on the axis.
export function lathe(profile, { sides = 32, seg = 3, axis = 'y', phase = 0 } = {}) {
  // the profile as a polyline with normals: fillets as arcs, sharp corners doubled
  const P = [], m = profile.length;
  for (let i = 0; i < m; i++) {
    const p = profile[i], prev = profile[i - 1], next = profile[i + 1];
    if (!prev || !next) { const d = prev ? norm2(p[0] - prev[0], p[1] - prev[1]) : norm2(next[0] - p[0], next[1] - p[1]); P.push({ p: [p[0], p[1]], n: [d[1], -d[0]] }); continue; }
    P.push(...fillet2(prev, p, next, p[2] ?? 0, seg, true));
  }
  const pos = [], nrm = [], uv = [], idx = [];
  let s = 0; const sv = P.map((q, i) => (i ? (s += Math.hypot(q.p[0] - P[i - 1].p[0], q.p[1] - P[i - 1].p[1])) : 0));
  const Rref = Math.max(...profile.map(p => p[0]));
  for (let i = 0; i < P.length; i++) for (let j = 0; j <= sides; j++) {
    const a = phase + TAU * j / sides, ca = Math.cos(a), sa = Math.sin(a), { p, n } = P[i];
    pos.push(p[0] * ca, p[1], -p[0] * sa); nrm.push(n[0] * ca, n[1], -n[0] * sa); uv.push(Rref * a, sv[i]);
  }
  const row = sides + 1;
  for (let i = 0; i < P.length - 1; i++) {
    if (Math.hypot(P[i].p[0] - P[i + 1].p[0], P[i].p[1] - P[i + 1].p[1]) < 1e-9) continue;   // a split corner's two normals
    for (let j = 0; j < sides; j++) { const a = i * row + j, b = a + 1, c = a + row, d = c + 1; idx.push(a, b, c, b, d, c); }
  }
  return toAxis(geometry(pos, nrm, uv, idx), axis, 'y');
}

// a rolled I-section along z (flanges across x, b wide; depth h along y), length L
export function iBeam(h, b, tw, tf, root, L, { axis = 'z', bevel = 0.0015, seg = 2, tip = 0.0015 } = {}) {
  const x = b / 2, y = h / 2, w = tw / 2, f = y - tf;
  const pts = [[-x, -y], [x, -y], [x, -f], [w, -f], [w, f], [x, f], [x, y], [-x, y], [-x, f], [-w, f], [-w, -f], [-x, -f]];
  const radii = [tip, tip, tip, root, root, tip, tip, tip, tip, root, root, tip];
  const g = extrude(outline(pts, radii, { seg: 3 }), L, { bevel, seg });
  g.translate(0, 0, -L / 2);
  return toAxis(g, axis);
}
// a hex head or nut, across-flats `across`, height along y from 0
export function hexPrism(across, height, { bevel = 0.0008, corner = 0.0006, seg = 1 } = {}) {
  const R = across / 2 / Math.cos(Math.PI / 6), pts = Array.from({ length: 6 }, (_, i) => [R * Math.cos(TAU * i / 6 + Math.PI / 6), R * Math.sin(TAU * i / 6 + Math.PI / 6)]);
  const g = seg > 0 ? extrude(outline(pts, Math.max(corner, bevel * 1.05), { seg: 1 }), height, { bevel, seg }) : extrude(outline(pts, 0), height, { bevel: 0 });
  return toAxis(g, 'y');
}
export function tube(points, radius, { sides = 10, steps = 48, closed = false, tension = 0.5 } = {}) {
  const c = new T.CatmullRomCurve3(points.map(p => new T.Vector3(...p)), closed, 'catmullrom', tension);
  return new T.TubeGeometry(c, steps, radius, sides, closed);
}
export function helix(R, wire, pitch, turns, { sides = 6, perTurn = 20 } = {}) {
  const pts = []; const n = Math.ceil(turns * perTurn);
  for (let i = 0; i <= n; i++) { const a = TAU * turns * i / n; pts.push(new T.Vector3(R * Math.cos(a), pitch * turns * i / n, R * Math.sin(a))); }
  return new T.TubeGeometry(new T.CatmullRomCurve3(pts), n, wire, sides, false);
}

function geometry(pos, nrm, uv, idx) {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
// a geometry built along z (or y) turned so that axis points along `axis`
function toAxis(g, axis, from = 'z') {
  if (axis === from) return g;
  const m = new T.Matrix4();
  if (from === 'z') { if (axis === 'y') m.makeRotationX(-Math.PI / 2); else if (axis === 'x') m.makeRotationY(Math.PI / 2); }
  else { if (axis === 'z') m.makeRotationX(Math.PI / 2); else if (axis === 'x') m.makeRotationZ(-Math.PI / 2); }
  return g.applyMatrix4(m);
}

// Collects geometry by material and merges each material's into one mesh (static props: one draw a material).
export class Batch {
  constructor({ minCaster = 0.04 } = {}) { this.by = new Map(); this.tris = 0; this.castTris = 0; this.minCaster = minCaster; }
  add(g, material, m = null, { cast } = {}) {
    const h = m ? g.clone().applyMatrix4(m) : g;
    if (m) g.dispose();
    if (cast === undefined) {
      h.computeBoundingBox(); const b = h.boundingBox;
      cast = !material.userData?.noCast && Math.max(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z) >= this.minCaster;
    }
    let e = this.by.get(material); if (!e) this.by.set(material, e = { cast: [], still: [] }); (cast ? e.cast : e.still).push(h);
    const n = (h.index ? h.index.count : h.attributes.position.count) / 3;
    this.tris += n; if (cast) this.castTris += n;
    return this;
  }
  build(group, { name = 'props', shadows = true } = {}) {
    const meshes = [];
    for (const [mat, e] of this.by) for (const [list, cast] of [[e.cast, true], [e.still, false]]) {
      if (!list.length) continue;
      for (const g of list) for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      const g = list.length === 1 ? list[0] : mergeGeometries(list.map(x => (x.index ? x : indexed(x))), false);
      for (const x of list) if (x !== g) x.dispose();
      const mesh = new T.Mesh(g, mat); mesh.name = `${name}:${mat.name || 'mat'}${cast ? '' : ':small'}`;
      mesh.castShadow = shadows && cast; mesh.receiveShadow = shadows; group.add(mesh); meshes.push(mesh);
    }
    this.by.clear();
    return meshes;
  }
}
function indexed(g) { const n = g.attributes.position.count; g.setIndex(Array.from({ length: n }, (_, i) => i)); return g; }

// matrix helpers
export const at = (x, y, z, rx = 0, ry = 0, rz = 0, s = 1) => new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new T.Vector3(s, s, s));
// a flat sticker (a quad in x, y facing +z) bent round a cylinder of radius R about y, its middle at +z: x becomes the
// angle round (give the quad segments across)
export function wrapY(g, R) {
  const P = g.attributes.position, N = g.attributes.normal;
  for (let i = 0; i < P.count; i++) { const a = P.getX(i) / R; P.setXYZ(i, R * Math.sin(a), P.getY(i), R * Math.cos(a)); N.setXYZ(i, Math.sin(a), 0, Math.cos(a)); }
  return g;
}
export const along = (a, b) => {   // a matrix taking +y to the segment a -> b (at a), its length 1 (scale y by the length yourself)
  const A = new T.Vector3(...a), d = new T.Vector3(...b).sub(A), L = d.length(), q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize());
  return new T.Matrix4().compose(A, q, new T.Vector3(1, L, 1));
};
