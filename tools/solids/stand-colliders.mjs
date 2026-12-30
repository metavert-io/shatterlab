// SOLIDS: what the baked pieces land on, as the page draws it. Each station's stand is PROPS's (web/src/props/stand.js),
// built here in node with three.js; every part it adds (an extrusion, a block, a jaw, a pad, a knob, a foot, a screw) is
// kept as the convex hull of its own vertices, in world coordinates, so a collider is the drawn part and no bigger than
// its hull (a T-slot's slots are filled; nothing a piece could pass into is left out). The rail under the stands is
// STAGE's (web/src/stage/set.js: an I-beam on the floor, a flange 12 mm thick top and bottom and a 12 mm web), three
// boxes; the floor is the bake's own (tools/solids/lib.mjs).
//   standParts(station, rail) -> [{ name, points: Float32Array (world, x y z ...), lo: [3], hi: [3] }]
//   railParts(rail)           -> [{ name, centre: [3], half: [3], lo, hi }]
//   lineStands(lab, ids)      -> every part of the stands of the stations named (default: every stand on the line) and the rail
//   partCollider(RP, part, S) -> a Rapier collider desc for a part, in a world S units to the metre
//   hullPlanes(part)          -> the part's hull as its face planes (n, c: n.x = c on the face, n outward), f64
//   depthInside(P, x, y, z)   -> how far inside a hull a point is (its nearest face's plane), 0 outside
//   segmentEnter(P, a, b)     -> where a segment first enters a hull, a fraction of it (null: it does not)
//   lineHulls(lab)            -> lineStands' parts, each with its planes: [{ p, P }]
//   firstHit(hulls, a, b)     -> where a segment first meets one of them or the floor (y = 0): { t, name } (null: nothing)
// (the queries are the hull's own planes, not Rapier's: its point queries on a convex hull are off by millimetres, inside
// and out (an 8-corner hull of a 32 x 8 x 32 mm block called 2,716 of 9,261 grid points round it inside that are not))
import * as THREE from 'three/webgpu';
import { ConvexHull } from 'three/examples/jsm/math/ConvexHull.js';
import { Batch } from '../../web/src/props/geo.js';
import { create } from '../../web/src/props/stand.js';

const bounds = P => { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let j = 0; j < P.length; j += 3) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], P[j + c]); hi[c] = Math.max(hi[c], P[j + c]); } return { lo, hi }; };

export function standParts(station, rail) {
  const kind = station.stand?.kind;
  if (!kind || kind === 'floor' || kind === 'set') return [];
  // (each part as stand.js adds it to its batch: the geometry placed by its matrix, before the batch merges them by material)
  const parts = [], add = Batch.prototype.add;
  Batch.prototype.add = function (g, material, m = null, o) {
    const h = m ? g.clone().applyMatrix4(m) : g, P = Float32Array.from(h.attributes.position.array);
    if (m) h.dispose();
    parts.push({ name: `${station.id}:${material.name || 'part'}`, points: P, ...bounds(P) });
    return add.call(this, g, material, m, o);
  };
  try { create(THREE, { station, rail }).dispose(); } finally { Batch.prototype.add = add; }
  return parts;
}

export function railParts(R) {
  const L = R.to - R.from, x = (R.from + R.to) / 2, z = R.z ?? 0, y0 = R.y ?? 0;
  const box = (name, h, cy) => ({ name, centre: [x, y0 + cy, z], half: [L / 2, h[1] / 2, h[2] / 2], lo: [R.from, y0 + cy - h[1] / 2, z - h[2] / 2], hi: [R.to, y0 + cy + h[1] / 2, z + h[2] / 2] });
  return [box('rail:bottom', [L, 0.012, R.width], 0.006), box('rail:web', [L, R.height - 0.024, 0.012], R.height / 2), box('rail:top', [L, 0.012, R.width], R.height - 0.006)];
}

export function lineStands(lab, ids = null) {
  const out = [];
  for (const st of lab.stations) if (!ids || ids.includes(st.id)) out.push(...standParts(st, lab.studio.rail));
  return [...out, ...railParts(lab.studio.rail)];
}

// a Rapier collider for a part (a fixed one: on no body), in a world S units to the metre (tools/solids/lib.mjs's rigid
// phase runs at RIGID_SCALE): its hull about its own centre, the collider placed there (single-precision support points
// metres from the origin lose the millimetres a contact needs)
export function partCollider(RP, part, S = 1) {
  if (part.half) return RP.ColliderDesc.cuboid(...part.half.map(x => x * S)).setTranslation(...part.centre.map(x => x * S));
  const c = part.lo.map((l, e) => (l + part.hi[e]) / 2), P = part.points.map((x, i) => (x - c[i % 3]) * S);
  return RP.ColliderDesc.convexHull(P).setTranslation(c[0] * S, c[1] * S, c[2] * S);
}

export function hullPlanes(part) {
  if (part.half) {
    const P = new Float64Array(24); let i = 0;
    for (let e = 0; e < 3; e++) for (const s of [-1, 1]) { const n = [0, 0, 0]; n[e] = s; P.set([...n, s * part.centre[e] + part.half[e]], i); i += 4; }
    return P;
  }
  const pts = []; for (let j = 0; j < part.points.length; j += 3) pts.push(new THREE.Vector3(part.points[j], part.points[j + 1], part.points[j + 2]));
  const h = new ConvexHull().setFromPoints(pts), P = new Float64Array(h.faces.length * 4);
  h.faces.forEach((f, i) => P.set([f.normal.x, f.normal.y, f.normal.z, f.constant], i * 4));
  return P;
}

export function depthInside(P, x, y, z) {
  let d = Infinity;
  for (let i = 0; i < P.length; i += 4) { const s = P[i] * x + P[i + 1] * y + P[i + 2] * z - P[i + 3]; if (s >= 0) return 0; if (-s < d) d = -s; }
  return d;
}

export function segmentEnter(P, a, b) {
  let t0 = 0, t1 = 1;
  for (let i = 0; i < P.length; i += 4) {
    const da = P[i] * a[0] + P[i + 1] * a[1] + P[i + 2] * a[2] - P[i + 3], db = P[i] * b[0] + P[i + 1] * b[1] + P[i + 2] * b[2] - P[i + 3];
    if (da >= 0 && db >= 0) return null;
    if (da >= 0) t0 = Math.max(t0, da / (da - db)); else if (db > 0) t1 = Math.min(t1, da / (da - db));
    if (t0 > t1) return null;
  }
  return t0;
}

export const lineHulls = (lab, ids) => lineStands(lab, ids).map(p => ({ p, P: hullPlanes(p) }));

export function firstHit(hulls, a, b) {
  let best = a[1] < 0 ? { t: 0, name: 'floor' } : b[1] < 0 ? { t: a[1] / (a[1] - b[1]), name: 'floor' } : null;
  const lo = [0, 1, 2].map(e => Math.min(a[e], b[e])), hi = [0, 1, 2].map(e => Math.max(a[e], b[e]));
  for (const { p, P } of hulls) {
    if (hi[0] < p.lo[0] || lo[0] > p.hi[0] || hi[1] < p.lo[1] || lo[1] > p.hi[1] || hi[2] < p.lo[2] || lo[2] > p.hi[2]) continue;
    const t = segmentEnter(P, a, b); if (t !== null && (!best || t < best.t)) best = { t, name: p.name };
  }
  return best;
}
