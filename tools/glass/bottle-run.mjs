// The bottle's burst test, up to its pieces' motion (the water is the bake's: bake-bottle.mjs): the bottle, the test's
// timeline, the burst's crack network and pieces (daedala/solvers/glass-bottle), and the pieces as rigid bodies (Rapier)
// that strike what stands round them and one another. One source for the bake and for the check (scenes/glass/bottle.ts).
//
// The test (web/src/glass/head.js has the head's motion and the pressure): ISO 7458's Method B. The crosshead lowers the
// sealing head onto the finish of the full bottle standing on the table, its gasket squeezed on the finish's top, its jaws
// close under the bead, and it lifts the bottle 5 mm so that it hangs by its finish; the pump raises the water's pressure at
// 1 MPa/s until the hoop stress p r / t reaches the glass's strength and the wall bursts (tHit). The pieces are carried with
// the bottle as it is lifted; the wall's pieces leave as the cracks free them, on the burst (glass-bottle's
// burstKinematics); the base when the ring of cracks round it closes, pushed down by the water at Joukowsky's speed for the
// pressure left then (p / (rho c): the base, 18 kg/m^2 against the water's 1.48 MPa s/m, takes the water's speed within
// 12 microseconds); the shoulder and the neck stay in the head's jaws (the jaws hold the bead; nothing else holds the rest).
//
// What the pieces strike (Rapier colliders): the table (its top plate, skirt and legs) and the floor round it, the drip
// tray's rim, the frame's four pillars and their collars (props/bottlepress.js draws them: meta.press.pillars), the head
// (moving, on head.js's law: its body, stem and skirt), the shoulder and neck held in it, and one another: each piece's
// collision shape is convex parts that hold its glass as the page draws it (pieceParts), and Rapier runs in millimetres
// (bottleShards). Contacts are glass on steel and rubber as in Daedala's glass-shards: restitution 0.25, friction 0.4
// (chosen there). A piece strikes the others only once it is free and they are too: until its cracks have closed round it,
// it is still the wall (the bake holds it where it stood; in fact the wall round it moves out with it), and held still
// beside the pieces already free it stopped them (with friction, the wall kept 35 % of its kinetic energy 2 ms after the
// burst; now 85 %, the rest lost where the wide pieces strike their neighbours). The bottle's curved pieces do not break again when they land (glass-shards splits a flat piece's
// polygon; it made squares of these, and the pieces that broke were not drawn).
//   bottleSetup({ at, table }) -> { S, pBurst, base, fr, pieces, K, head, press, launch, rnd }
//   bottleShards(R, setup, { seconds, floor, studio }) -> { frameTimes, tracks, events, died, hulls, steps, settled }
//   readTracks(dir) -> { frameTimes, tracks } (the bake's files, for the check)
//   pieceOverlaps, headChecks, boxClearance: the checks on a run's kept frames (the bake's and scenes/glass/bottle.ts's)
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { bottleShape, burstPressure, bottleFracture, bottlePieces, burstKinematics, WATER } from 'daedala/solvers/glass-bottle';
import { ShapeUtils, Vector2, Vector3 } from 'three';
import { ConvexHull } from 'three/addons/math/ConvexHull.js';
import { shardTracks } from 'daedala/solvers/glass-shards';
import { headAt, insideHead } from '../../web/src/glass/head.js';
import { wallMid, wallInner, wallOutline, neckRadii, latheProfile, LATHE } from '../../web/src/glass/bottle-shape.js';

const G = 9.81;
// the pressure's rise: ISO 7458:1984 section 3.2.1 c) and 3.2.2.2 b), 10 +- 2 bar/s (1 +- 0.2 MPa/s) until it breaks
export const RATE = 1e6;   // Pa/s
// the frame's pillars (props/bottlepress.js: x and z +-off from the table's centre, radius r, from the table's top to top;
// a collar at each foot)
export const PILLARS = { off: 0.24, r: 0.022, top: 0.87, collar: { r: 0.036, h: 0.014 } };
const E = 0.25, MU = 0.4, THREE = { ShapeUtils, Vector2 };
// the bottle as the bake gives it to the page (meta.shape) and bottle-shape.js reads it
export const shapeOf = (S, fr) => ({ R: S.R, Ri: S.Ri, wall: S.wall, body: S.body, shoulder: S.shoulder, neckR: S.neckR, ri: S.ri, neck: S.neck, baseT: S.base, H: S.H, profile: S.profile, Rm: S.Rm, W: fr.W, Hwall: fr.H });

// The sealing head (head.js moves it; props/bottlepress.js draws it), sized for this bottle's finish (a bead 30 mm across,
// 2 mm deep with a 1.5 x 2 mm chamfer under it, over a 27 mm neck; a 21 mm bore). Chosen:
//  - a steel body 80 mm across and 45 mm deep on a 30 mm stem from the crosshead (60 mm), a skirt round the finish (its bore
//    72 mm) down to a carrier plate (a 35 mm hole: the bead passes it), on which two jaws slide along x: closed, their bore
//    is 0.2 mm over the neck and their top edge bears on the bead's chamfer; open, each is 8 mm out (the bead passes
//    them, 0.9 mm clear at their tips);
//  - the gasket: a 3 mm disc of nitrile rubber, 70 Shore A, 34 mm across with a 6 mm port for the water, squeezed 0.5 mm
//    on the finish's top as the head seats; the clamp the jaws give at the burst is ASME VIII-1 Appendix 2's for a flat
//    gasket (Table 2-5.1: m = 0.5 and y = 0 for an elastomer under 75 Shore A): p pi G^2 / 4 on the sealed area out to the
//    contact's mean diameter G, and 2 b pi G m p to keep the gasket sealed (b half the contact's width, the finish's top
//    from the bore to the bead);
//  - the crosshead's approach (40 mm at 50 mm/s), the seat (0.5 mm at 5 mm/s), the jaws' stroke (0.15 s), the lift (5 mm in
//    0.25 s: the base clear of the tray), a 0.1 s pause before the pump starts;
//  - the inlet (the hose from the pump on the table's shelf) at the back, the pressure transducer on the right, both on the
//    body's side 22 mm above its underside (props/bottlepress.js draws them; they are not colliders).
export function testHead(S, base, pBurst, tau) {
  const gasket = { r: 0.017, port: 0.003, t: 0.003, seat: 0.0005, shore: 70 }, bead = S.neckR + 0.0015, seated = gasket.t - gasket.seat;
  // (the closed jaws' inner edge meets the chamfer under the bead, which runs from the neck 4 mm below the top out to the
  // bead 2 mm below it, this far below the finish's top)
  const rJ = S.neckR + 0.0002, under = 0.004 - (rJ - S.neckR) / 0.0015 * 0.002;
  const jaws = { r: rJ, out: 0.027, open: 0.008, top: seated + under, bottom: seated + under + 0.010 };
  const shape = { R: 0.040, body: 0.045, stem: { r: 0.015, h: 0.06 }, gasket, skirt: { rIn: 0.036 }, jaws, carrier: { rIn: 0.0175, bottom: jaws.bottom + 0.005 }, inlet: { y: 0.022, dir: [0, 0, -1], hex: 0.014, len: 0.02, hose: 0.012 }, transducer: { y: 0.022, dir: [1, 0, 0], d: 0.019, len: 0.055, hex: 0.022 } };
  const approach = 0.04, vDown = 0.05, vSeat = 0.005, tJaw = 0.15, hang = 0.005, tLift = 0.25, pause = 0.1;
  const tTouch = approach / vDown, tSeat = tTouch + gasket.seat / vSeat, tClosed = tSeat + tJaw, tLifted = tClosed + tLift, tPump = tLifted + pause, tHit = tPump + pBurst / RATE;
  const G2 = S.ri + bead, b = (bead - S.ri) / 2, m = 0.5, Hs = Math.PI / 4 * G2 * G2 * pBurst, Hp = 2 * b * Math.PI * G2 * m * pBurst;
  return {
    axis: [base[0], base[2]], ySeat: base[1] + S.H + seated, approach, vDown, vSeat, tJaw, hang, tLift, pause, tTouch, tSeat, tClosed, tLifted, tPump, tHit, rate: RATE, pBurst, tau, gasket, shape,
    clamp: { force: Hs + Hp, sealed: Hs, gasket: Hp, G: G2, b, m, y: 0, source: 'ASME BPVC VIII-1 Appendix 2, Table 2-5.1 (elastomer under 75 Shore A)' },
  };
}

export function bottleSetup({ at, table }) {
  const S = bottleShape(), pBurst = burstPressure({ strength: S.strength, R: S.R, wall: S.wall });
  const base = [at[0], at[1] + table, at[2]];   // (the table's top under the bottle's foot, where it stands)
  const fr = bottleFracture({ shape: S, seed: 5 });
  const pieces = bottlePieces(fr, S, { centre: base });
  const K = burstKinematics(S, { pressure: pBurst });
  const head = testHead(S, base, pBurst, fr.tau), tHit = head.tHit;
  // the frame (props/bottlepress.js): its table, tray and pillars; the die plate's old face (capTop, tContact, vPress) is
  // the crosshead's underside at the start, on the head's stem, until the props read meta.head
  const press = { tableSize: [1.6, 0.08, 1.6], tray: [1.2, 0.03, 1.2], pillars: PILLARS, platen: [0.34, 0.07, 0.34], capTop: headAt(head, 0).y + head.shape.body + head.shape.stem.h - base[1], tContact: 0, vPress: 0 };
  // ---- each piece's release and its velocity then (world, m/s and rad/s)
  const rnd = (s => () => { s = (s * 16807) % 2147483647; return s / 2147483647; })(97);
  // (the base is free when the ring of cracks round it has closed: when the last of the wall's pieces along it is free)
  const yLo = -fr.H / 2 + 1e-4; let tBase = 0;
  for (const pc of pieces) if (pc.kind === 'wall') { let v0 = Infinity; for (let k = 1; k < pc.poly.length; k += 2) v0 = Math.min(v0, pc.poly[k]); if (v0 < yLo) tBase = Math.max(tBase, pc.t); }
  const uBase = pBurst * Math.exp(-tBase / fr.tau) / (WATER.rho * WATER.c);
  const launch = pieces.map(pc => {
    const d = [pc.p[0] - base[0], 0, pc.p[2] - base[2]], r = Math.hypot(d[0], d[2]) || 1;
    let v = [0, 0, 0], w = [0, 0, 0], t = tHit + (pc.t ?? 0);
    if (pc.kind === 'wall') {
      // out at the wall's speed from the burst's energy (burstKinematics), its momentum the wall's over the piece: the wall
      // moves out everywhere at vWall, so the piece's centre at vWall r / Rm (r its centre's distance from the axis: a wide
      // piece's centre is inside the wall, and its glass moves out in directions that partly cancel); each piece within
      // +-20 % of it (chosen), up or down by up to 15 % of it (chosen); spinning at up to 30 rad/s about each axis (chosen:
      // the order of that scatter across a piece, 0.4 vWall over its 4 cm or so, 32 rad/s)
      const k = K.vWall * Math.min(1, r / S.Rm) * (0.8 + 0.4 * rnd());
      v = [d[0] / r * k, (rnd() - 0.5) * 0.3 * K.vWall, d[2] / r * k];
      w = [(rnd() - 0.5) * 60, (rnd() - 0.5) * 60, (rnd() - 0.5) * 60];
    } else if (pc.kind === 'base') { t = tHit + tBase; v = [0, -uBase, 0]; }
    return { t, v, w, held: pc.kind === 'neck' };
  });
  for (let k = 0; k < 5; k++) rnd();   // (the draws the neck's launch once took: the water's lattice is laid as it was)
  return { S, pBurst, base, fr, pieces, K, head, press, launch, rnd, tBase, uBase };
}

// ---- helpers: a symmetric 3x3's eigenvalues and vectors (Jacobi), a rotation's quaternion, a polygon's inside
function eigSym3(A) {
  const a = A.slice(), V = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  for (let sweep = 0; sweep < 60; sweep++) {
    if (a[1] ** 2 + a[2] ** 2 + a[5] ** 2 < 1e-30 * (a[0] ** 2 + a[4] ** 2 + a[8] ** 2)) break;
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      const apq = a[p * 3 + q]; if (apq === 0) continue;
      const th = (a[q * 3 + q] - a[p * 3 + p]) / (2 * apq), t = (th >= 0 ? 1 : -1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 3; k++) { const x = a[k * 3 + p], y = a[k * 3 + q]; a[k * 3 + p] = c * x - s * y; a[k * 3 + q] = s * x + c * y; }
      for (let k = 0; k < 3; k++) { const x = a[p * 3 + k], y = a[q * 3 + k]; a[p * 3 + k] = c * x - s * y; a[q * 3 + k] = s * x + c * y; }
      for (let k = 0; k < 3; k++) { const x = V[k * 3 + p], y = V[k * 3 + q]; V[k * 3 + p] = c * x - s * y; V[k * 3 + q] = s * x + c * y; }
    }
  }
  // (a proper rotation: its columns a right-handed frame)
  const det = V[0] * (V[4] * V[8] - V[5] * V[7]) - V[1] * (V[3] * V[8] - V[5] * V[6]) + V[2] * (V[3] * V[7] - V[4] * V[6]);
  if (det < 0) for (let k = 0; k < 3; k++) V[k * 3 + 2] = -V[k * 3 + 2];
  return { values: [a[0], a[4], a[8]], V };
}
function quatOfMatrix(m) {   // row-major, columns the frame's axes -> [x, y, z, w]
  const [m00, m01, m02, m10, m11, m12, m20, m21, m22] = m, tr = m00 + m11 + m22; let q;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4]; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s]; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s]; }
  const l = Math.hypot(...q); return q.map(x => x / l);
}
const inv3 = m => { const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C; return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det]; };
const insidePoly = (P, x, y) => { let c = false; for (let i = 0, n = P.length / 2, j = n - 1; i < n; j = i++) { const xi = P[i * 2], yi = P[i * 2 + 1], xj = P[j * 2], yj = P[j * 2 + 1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };

// each piece's collision shape: convex parts (hulls of points in its own frame, about its centre of mass) that hold the glass
// as the page draws it (bottle-shape.js), so no drawn piece is inside another while their parts do not overlap (Rapier keeps
// them within the tolerance bottleShards sets, a tenth of a millimetre, chosen). A wall piece: its outline as the page cuts it into triangles, the
// triangles joined into convex pieces (Hertel and Mehlhorn's: a diagonal goes while both its ends stay convex), each cut
// round the bottle into strips no wider than 10 mm (the wall is straight up it); each part the hull of its strip's outline
// and a 4 mm lattice over it, on the outside face and on the inside face (so the heavier heel and the thinner places are
// held as drawn). The outside bows out between the lattice's points by 0.06 mm; the inside is concave, so a part spans it
// by a chord, up to 0.35 mm inside the drawn face (it holds what touches that face that far off it).
// The shoulder and neck: its drawn lathe (40 segments round) two segments to a part, in bands up its profile (the
// straight neck one band). The base: the same, in three rings (the punt, its slope, the heel).
//   pieceParts(B) -> per piece [Float32Array (x, y, z, ...), ...]   pieceHulls(B) -> per piece all its parts' points
// a polygon's triangles joined into convex pieces (Hertel-Mehlhorn), counter-clockwise: [[u, v], ...] each
function convexPieces(V, tris) {
  const cross = (a, b, c) => (V[b][0] - V[a][0]) * (V[c][1] - V[b][1]) - (V[b][1] - V[a][1]) * (V[c][0] - V[b][0]);
  const polys = tris.map(t => (cross(t[0], t[1], t[2]) >= 0 ? t.slice() : [t[0], t[2], t[1]]));
  const convex = P => { for (let k = 0, n = P.length; k < n; k++) if (cross(P[(k + n - 1) % n], P[k], P[(k + 1) % n]) < -1e-14) return false; return true; };
  for (let merged = true; merged;) {
    merged = false;
    for (let a = 0; a < polys.length && !merged; a++) for (let b = a + 1; b < polys.length && !merged; b++) {
      const A = polys[a], Bp = polys[b];
      // a shared edge: A has i -> j, B has j -> i
      for (let x = 0; x < A.length && !merged; x++) {
        const i = A[x], j = A[(x + 1) % A.length], y = Bp.findIndex((q, k) => q === j && Bp[(k + 1) % Bp.length] === i); if (y < 0) continue;
        const M = []; for (let k = 0; k < A.length; k++) M.push(A[(x + 1 + k) % A.length]);   // j ... i round A
        for (let k = 2; k < Bp.length; k++) M.push(Bp[(y + k) % Bp.length]);               // then B's other corners
        if (convex(M)) { polys[a] = M; polys.splice(b, 1); merged = true; }
      }
    }
  }
  return polys.map(P => P.map(k => V[k]));
}
// a convex polygon cut to u0 <= u <= u1 (or v, axis 1: Sutherland and Hodgman's)
function clipSlab(P, u0, u1, axis = 0) {
  let out = P;
  for (const [lo, s] of [[u0, 1], [u1, -1]]) {
    const inP = out, res = [], f = q => s * (q[axis] - lo);
    for (let k = 0; k < inP.length; k++) { const a = inP[k], b = inP[(k + 1) % inP.length], fa = f(a), fb = f(b); if (fa >= 0) res.push(a); if ((fa >= 0) !== (fb >= 0)) { const t = fa / (fa - fb); res.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } }
    out = res;
  }
  return out;
}
// a part's hull as Rapier takes it: worked out here in double precision (three's quickhull), given to Rapier as a convex
// mesh (Rapier's own hull of these small, nearly flat clouds left up to 10 mm of their own points out of it, and the pieces
// went through one another there) -> ColliderDesc, or null for a part with no volume
export function hullDesc(R, pts) {
  const V = []; for (let k = 0; k < pts.length; k += 3) V.push(new Vector3(pts[k], pts[k + 1], pts[k + 2]));
  let H; try { H = new ConvexHull().setFromPoints(V); } catch { return null; }
  const verts = [], idx = [], at = new Map(), id = v => { let k = at.get(v); if (k === undefined) { at.set(v, k = verts.length / 3); verts.push(v.x, v.y, v.z); } return k; };
  for (const f of H.faces) { const ring = []; let e = f.edge; do { ring.push(id(e.head().point)); e = e.next; } while (e !== f.edge); for (let k = 1; k + 1 < ring.length; k++) idx.push(ring[0], ring[k], ring[k + 1]); }
  if (idx.length < 12) return null;
  return R.ColliderDesc.convexMesh(Float32Array.from(verts), Uint32Array.from(idx));
}
// points with none closer than 0.1 mm to another
function distinct(pts, tol = 1e-4) {
  const out = [];
  for (let k = 0; k < pts.length; k += 3) { let near = false; for (let j = 0; j < out.length && !near; j += 3) near = Math.abs(out[j] - pts[k]) < tol && Math.abs(out[j + 1] - pts[k + 1]) < tol && Math.abs(out[j + 2] - pts[k + 2]) < tol; if (!near) out.push(pts[k], pts[k + 1], pts[k + 2]); }
  return Float32Array.from(out);
}
// a convex polygon's corners and points along its edges every step round the bottle (none up it: the wall is straight
// up it, and points in a line up it left Rapier's hulls degenerate)
function edgePoints(P, step) {
  const out = P.map(q => q.slice());
  for (let k = 0; k < P.length; k++) { const a = P[k], b = P[(k + 1) % P.length], m = Math.ceil(Math.abs(b[0] - a[0]) / step - 1e-9); for (let s = 1; s < m; s++) out.push([a[0] + (b[0] - a[0]) * s / m, a[1] + (b[1] - a[1]) * s / m]); }
  return out;
}
// a convex polygon's corners, its edges every step and a lattice of that step inside it
function latticeIn(P, step) {
  const out = P.map(q => q.slice()), flat = P.flat();
  for (let k = 0; k < P.length; k++) { const a = P[k], b = P[(k + 1) % P.length], m = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step); for (let s = 1; s < m; s++) out.push([a[0] + (b[0] - a[0]) * s / m, a[1] + (b[1] - a[1]) * s / m]); }
  let lo = [Infinity, Infinity], hi = [-Infinity, -Infinity]; for (const q of P) { lo = [Math.min(lo[0], q[0]), Math.min(lo[1], q[1])]; hi = [Math.max(hi[0], q[0]), Math.max(hi[1], q[1])]; }
  for (let u = lo[0] + step / 2; u < hi[0]; u += step) for (let v = lo[1] + step / 2; v < hi[1]; v += step) if (insidePoly(flat, u, v)) out.push([u, v]);
  return out;
}
export function pieceParts(B) {
  const { S, base, fr, pieces } = B, sh = shapeOf(S, fr), Rm = S.Rm, t = S.wall, yMid = wallMid(sh), Ro = Rm + t / 2;
  const wallPoint = (u, v, r) => { const th = u / Rm; return [base[0] + r * Math.sin(th), base[1] + yMid + v, base[2] + r * Math.cos(th)]; };
  const ring = (pts, pc, r, y, phis) => { for (const f of phis) pts.push(base[0] + r * Math.sin(f) - pc.p[0], base[1] + y - pc.p[1], base[2] + r * Math.cos(f) - pc.p[2]); };
  const sectors = () => { const out = []; for (let s = 0; s < LATHE / 2; s++) out.push([0, 1, 2].map(j => (2 * s + j) / LATHE * Math.PI * 2)); return out; };
  return pieces.map(pc => {
    const parts = [];
    if (pc.kind === 'wall') {
      const [U, V, N] = pc.basis, P32 = Array.from(Float32Array.from(pc.poly));   // (the outline as pieces.bin keeps it: the page cuts that)
      const local = w => { const d = [w[0] - pc.p[0], w[1] - pc.p[1], w[2] - pc.p[2]]; return [d[0] * U[0] + d[1] * U[1] + d[2] * U[2], d[0] * V[0] + d[1] * V[1] + d[2] * V[2], d[0] * N[0] + d[1] * N[1] + d[2] * N[2]]; };
      const { shape, tris } = wallOutline(THREE, P32), at = new Map(shape.map((q, k) => [q, k]));
      for (const Q of convexPieces(shape.map(q => [q.x, q.y]), tris.map(T => [at.get(T.A), at.get(T.B), at.get(T.C)]))) {
        let u0 = Infinity, u1 = -Infinity; for (const q of Q) { u0 = Math.min(u0, q[0]); u1 = Math.max(u1, q[0]); }
        const k = Math.max(1, Math.ceil((u1 - u0) / 0.010 - 1e-9)), w = (u1 - u0) / k;
        for (let j = 0; j < k; j++) {
          const Cu = clipSlab(Q, u0 + j * w, j === k - 1 ? u1 : u0 + (j + 1) * w); if (Cu.length < 3) continue;
          let v0 = Infinity, v1 = -Infinity; for (const q of Cu) { v0 = Math.min(v0, q[1]); v1 = Math.max(v1, q[1]); }
          const kv = Math.max(1, Math.ceil((v1 - v0) / 0.020 - 1e-9)), h = (v1 - v0) / kv;
          for (let jv = 0; jv < kv; jv++) {
            const C = clipSlab(Cu, v0 + jv * h, jv === kv - 1 ? v1 : v0 + (jv + 1) * h, 1); if (C.length < 3) continue;
            const pts = [];
            for (const q of edgePoints(C, 0.004)) for (const r of [Ro, wallInner(sh, q[0], q[1])]) pts.push(...local(wallPoint(q[0], q[1], r)));
            parts.push(distinct(pts));
          }
        }
      }
    } else if (pc.kind === 'neck') {
      // bands up the drawn profile: the outside and inside at each of its heights, the lip; the straight neck one band
      const prof = latheProfile(sh, 2), nY = 15, bands = [];
      for (let k = 0; k < nY - 1; k++) {
        const lo = [prof[k], prof[2 * nY + 2 - k]], hi = [prof[k + 1], prof[2 * nY + 1 - k]], straight = prof[k][1] >= S.body + S.shoulder;
        if (straight && bands.length && bands[bands.length - 1].straight) bands[bands.length - 1].pts.splice(2, 2, ...hi);
        else bands.push({ straight, pts: [...lo, ...hi] });
      }
      bands.push({ pts: prof.slice(nY - 1, nY + 4) });   // (the lip: the neck's top ring, its bead and the bore's top)
      for (const { pts: pr } of bands) for (const phis of sectors()) { const pts = []; for (const [r, y] of pr) ring(pts, pc, r, y, phis); parts.push(Float32Array.from(pts)); }
    } else {
      // the base: the punt, its slope out to the bore, the heel (from the drawn profile)
      const pr = latheProfile(sh, 1);
      const rings = [[pr[0], [S.Ri * 0.4, 0], pr[5], pr[6]], [[S.Ri * 0.4, 0], [S.Ri, 0], pr[4], pr[5]], [[S.Ri, 0], pr[1], pr[2], pr[3], pr[4]]];
      for (const rr of rings) for (const phis of sectors()) { const pts = []; for (const [r, y] of rr) ring(pts, pc, r, y, phis); parts.push(Float32Array.from(pts)); }
    }
    return parts;
  });
}
export const pieceHulls = B => pieceParts(B).map(parts => { const all = []; for (const p of parts) all.push(...p); return Float32Array.from(all); });

// what stands behind the test frame (STAGE's web/src/stage/set.js draws it): a soft box 1.2 x 0.85 m, its face 1.05 m behind the
// bottle and its middle 0.38 m over the table's top, in a black housing 40 mm deep; a 30 mm post 50 mm out from either side
// of it, each on a 0.4 m foot on the floor. -> world boxes { min, max }
export function softboxBoxes(c) {
  const pz = c[2] - 1.05, py = c[1] + 0.38, pw = 1.2, ph = 0.85, out = [];
  const box = (cc, sz) => out.push({ min: cc.map((x, k) => x - sz[k] / 2), max: cc.map((x, k) => x + sz[k] / 2) });
  box([c[0], py, pz], [pw, ph, 0.002]);
  box([c[0], py, pz - 0.03], [pw + 0.06, ph + 0.06, 0.04]);
  for (const dx of [-pw / 2 - 0.05, pw / 2 + 0.05]) { box([c[0] + dx, (py + ph / 2) / 2, pz - 0.05], [0.03, py + ph / 2, 0.03]); box([c[0] + dx, 0.0125, pz - 0.05], [0.4, 0.025, 0.04]); }
  return out;
}

export function bottleShards(R, B, { seconds = 1.0, floor = 0, studio = null, dt = 1 / 4000 } = {}) {
  const { base, pieces, head: hd, press: pr, launch } = B, X = base[0], T = base[1], Z = base[2], tHit = hd.tHit;
  // (Rapier works in millimetres here, about the bottle's foot: in metres its queries on hulls a few millimetres across were
  // out by up to 10 mm, single precision against its tolerances, and the pieces went through one another; in millimetres
  // they are within 2 micrometres. Masses stay in kg: inertia in kg mm^2, forces in kg mm/s^2)
  const K = 1000, at = p => ({ x: (p[0] - X) * K, y: (p[1] - T) * K, z: (p[2] - Z) * K }), back = t => [t.x / K + X, t.y / K + T, t.z / K + Z], mm = h => h.map(x => x * K);
  const world = new R.World({ x: 0, y: -G * K, z: 0 });
  // (chosen, from the runs: lengthUnit 0.1 m, so Rapier's speed cap is 40 m/s, ten times the fastest piece; the penetration
  // it allows between bodies a thousandth of it, 0.1 mm (its default, five thousandths, left pieces resting half a
  // millimetre into one another). Its contacts are springs of a natural frequency, 30 Hz by default for a 60 Hz step: here
  // 2000 Hz, scaled with the step, as stiff for each 1/4000 s as the default is for 1/60 s (at 30 Hz a contact took some
  // 50 ms to push two pieces apart, and they went 0.5 mm into one another meanwhile))
  world.lengthUnit = 0.1 * K; world.timestep = dt;
  world.integrationParameters.normalizedAllowedLinearError = 0.001; world.integrationParameters.contact_natural_frequency = 30 * (1 / 60) / dt;
  const queue = new R.EventQueue(true);
  // (the pieces strike what stands round them and one another: each piece's parts are one body, which does not strike itself;
  // a piece not yet free waits in a group of its own, which strikes nothing)
  const ENV = 1, PIECE = 2, WAIT = 4, gEnv = (ENV << 16) | PIECE, gPiece = (PIECE << 16) | ENV | PIECE, gWait = (WAIT << 16) | ENV;
  const fixed = (desc, c) => { const b = world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(...Object.values(at(c)))); world.createCollider(desc.setFriction(MU).setRestitution(E).setCollisionGroups(gEnv), b); return b; };
  const box = (c, sz) => fixed(R.ColliderDesc.cuboid(sz[0] / 2 * K, sz[1] / 2 * K, sz[2] / 2 * K), c);
  // the floor, the table (props/bottlepress.js: a 30 mm top plate, its skirt 34 mm in, square legs 70 mm in), the tray's rim
  const ts = pr.tableSize, tr = pr.tray;
  box([X, floor - 0.5, Z], [100, 1, 100]);
  box([X, T - 0.015, Z], [ts[0], 0.03, ts[2]]);
  box([X, T - 0.03 - (ts[1] - 0.03) / 2, Z], [ts[0] - 0.06, ts[1] - 0.03, ts[2] - 0.06]);
  for (const ax of [-1, 1]) for (const az of [-1, 1]) box([X + ax * (ts[0] / 2 - 0.07), (floor + T - 0.03) / 2, Z + az * (ts[2] / 2 - 0.07)], [0.08, T - 0.03 - floor, 0.08]);
  for (const [sx, sz, w, d] of [[0, -1, tr[0], 0.012], [0, 1, tr[0], 0.012], [-1, 0, 0.012, tr[2]], [1, 0, 0.012, tr[2]]]) box([X + sx * tr[0] / 2, T + tr[1] / 2, Z + sz * tr[2] / 2], [w, tr[1], d]);
  // the soft box behind the frame, its housing, posts and feet (STAGE's: softboxBoxes)
  for (const b of softboxBoxes(base)) box(b.min.map((x, k) => (x + b.max[k]) / 2), b.min.map((x, k) => b.max[k] - x));
  // the pillars and their collars
  const PL = pr.pillars;
  for (const ax of [-1, 1]) for (const az of [-1, 1]) {
    fixed(R.ColliderDesc.cylinder(PL.top / 2 * K, PL.r * K), [X + ax * PL.off, T + PL.top / 2, Z + az * PL.off]);
    fixed(R.ColliderDesc.cylinder(PL.collar.h / 2 * K, PL.collar.r * K), [X + ax * PL.off, T + PL.collar.h / 2, Z + az * PL.off]);
  }
  // the head: moving on head.js's law (it holds from the lift on), its body and stem, and its skirt down to the carrier as
  // 16 staves round it (the jaws and the gasket are inside it, round the finish)
  const HS = hd.shape, headBody = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(...Object.values(at([X, headAt(hd, tHit).y, Z]))));
  const headPart = (desc, c) => world.createCollider(desc.setTranslation(c[0] * K, c[1] * K, c[2] * K).setFriction(MU).setRestitution(E).setCollisionGroups(gEnv), headBody);
  headPart(R.ColliderDesc.cylinder(HS.body / 2 * K, HS.R * K), [0, HS.body / 2, 0]);
  headPart(R.ColliderDesc.cylinder(HS.stem.h / 2 * K, HS.stem.r * K), [0, HS.body + HS.stem.h / 2, 0]);
  { const n = 16, rr = (HS.skirt.rIn + HS.R) / 2, w = 2 * HS.R * Math.tan(Math.PI / n), h = HS.carrier.bottom;
    for (let k = 0; k < n; k++) { const f = k / n * Math.PI * 2, c = [rr * Math.sin(f), -h / 2, rr * Math.cos(f)], q = { x: 0, y: Math.sin(f / 2), z: 0, w: Math.cos(f / 2) }; headPart(R.ColliderDesc.cuboid(w / 2 * K, h / 2 * K, (HS.R - HS.skirt.rIn) / 2 * K).setRotation(q), c); } }

  // ---- the pieces: each a body from the start, carried (kinematic) until it is let go, then free (dynamic); the shoulder and
  // neck never let go (held in the head's jaws)
  const parts = pieceParts(B), hulls = parts.map(ps => { const all = []; for (const p of ps) all.push(...p); return Float32Array.from(all); });
  const bodies = [], rb = [], pieceOf = new Map(), lastHit = new Float64Array(pieces.length).fill(-1);
  const restP = pieces.map(pc => pc.p.slice()), restQ = pieces.map(pc => pc.q.slice());
  // (where the lift has carried each: the bottle raised with the head)
  const carried = (i, t) => { const l = headAt(hd, t).lift; return [restP[i][0], restP[i][1] + l, restP[i][2]]; };
  let colliders = 0;
  pieces.forEach((pc, i) => {
    let r = 0; for (let k = 0; k < hulls[i].length; k += 3) r = Math.max(r, Math.hypot(hulls[i][k], hulls[i][k + 1], hulls[i][k + 2])); rb[i] = r;
    // (its own mass and inertia, from the bottle: the parts are filled, the piece is a shell)
    const { values, V } = eigSym3(inv3(pc.IbInv)), fq = quatOfMatrix(V);
    const body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(...Object.values(at(carried(i, tHit)))).setRotation({ x: pc.q[0], y: pc.q[1], z: pc.q[2], w: pc.q[3] })
      .setAdditionalMassProperties(pc.mass, { x: 0, y: 0, z: 0 }, { x: values[0] * K * K, y: values[1] * K * K, z: values[2] * K * K }, { x: fq[0], y: fq[1], z: fq[2], w: fq[3] }));
    for (const h of parts[i]) {
      const desc = hullDesc(R, mm(h)); if (!desc) continue;   // (a part with no volume: a sliver of the outline)
      desc.setDensity(0).setFriction(MU).setRestitution(E).setCollisionGroups(launch[i].held ? gPiece : gWait).setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(pc.mass * 20 * K);
      pieceOf.set(world.createCollider(desc, body).handle, i); colliders++;
    }
    bodies.push(body);
  });
  const pending = pieces.map((_, i) => i).filter(i => !launch[i].held).sort((a, b) => launch[a].t - launch[b].t);
  const free = new Uint8Array(pieces.length), settled = new Float64Array(pieces.length).fill(-1), slowSince = new Float64Array(pieces.length).fill(-1), died = new Float64Array(pieces.length).fill(Infinity);

  // ---- kept frames: every piece standing at the start and as the jaws close, raised as the lift ends (the lift is steady:
  // the page's interpolation between the two is exact); still through the pressure's rise; from the burst each moving piece
  // at the frame rate of the moment (every step through its first 20 ms, its releases steps of their own; 1 kHz to 0.1 s,
  // 240 to 0.3 s, 120 after), only when it has moved (shardTracks holds a piece between its records)
  const frameTimes = [0, hd.tClosed, hd.tLifted], tracks = pieces.map((pc, i) => ({ f: [0, 1, 2], p: [...restP[i], ...restQ[i], ...restP[i], ...restQ[i], ...carried(i, hd.tLifted), ...restQ[i]] }));
  const rate = t => t < tHit + 0.02 ? Infinity : t < tHit + 0.1 ? 1000 : t < tHit + 0.3 ? 240 : 120;
  const keep = (i, k) => {
    const b = bodies[i], tt = back(b.translation()), q = b.rotation(), tr2 = tracks[i], L = tr2.p, a = L.length - 7, pose = [tt[0], tt[1], tt[2], q.x, q.y, q.z, q.w];
    const moved = Math.hypot(pose[0] - L[a], pose[1] - L[a + 1], pose[2] - L[a + 2]) + (1 - Math.abs(pose[3] * L[a + 3] + pose[4] * L[a + 4] + pose[5] * L[a + 5] + pose[6] * L[a + 6])) * rb[i]; if (moved < 1e-6) return;
    const lf = tr2.f[tr2.f.length - 1];
    if (lf < k - 1) { tr2.f.push(k - 1); for (let j = 0; j < 7; j++) L.push(L[a + j]); }   // (still until the frame before)
    tr2.f.push(k); L.push(...pose);
  };
  const events = [], force = new Float64Array(pieces.length), byMoving = new Uint8Array(pieces.length), struck = [];
  let woken = 0;
  // (nothing moves between the lift and the burst: the run starts there, every piece where the lift left it)
  const tEnd = tHit + seconds;
  let time = tHit, next = 0, steps = 0, nextKeep = tHit;
  while (time < tEnd - 1e-12) {
    let t1 = Math.min(time + dt, tEnd);
    if (next < pending.length && launch[pending[next]].t > time + 1e-12 && launch[pending[next]].t < t1) t1 = launch[pending[next]].t;
    world.timestep = t1 - time;
    headBody.setNextKinematicTranslation(at([X, headAt(hd, t1).y, Z]));
    for (let i = 0; i < pieces.length; i++) if (bodies[i] && !free[i]) bodies[i].setNextKinematicTranslation(at(carried(i, t1)));
    world.step(queue); steps++;
    time = t1;
    // the strikes: each piece's change of velocity from the contact force over the step, its parts' contacts summed; a
    // piece fixed where it came to rest is free again when a moving piece (faster than 5 cm/s) strikes it hard enough to
    // change its speed by 5 cm/s (what only lies on it does not)
    queue.drainContactForceEvents(ev => {
      const a = pieceOf.get(ev.collider1()), b = pieceOf.get(ev.collider2()), f = ev.totalForceMagnitude();
      for (const [i, j] of [[a, b], [b, a]]) {
        if (i === undefined) continue; if (!force[i]) struck.push(i); force[i] += f;
        if (j !== undefined && settled[i] >= 0 && settled[j] < 0 && free[j] && bodies[j]) { const v = bodies[j].linvel(); if (Math.hypot(v.x, v.y, v.z) / K > 0.05) byMoving[i] = 1; }
      }
    });
    for (const i of struck) {
      const dv = force[i] * world.timestep / pieces[i].mass / K; force[i] = 0;
      if (settled[i] >= 0 && byMoving[i] && dv > 0.05 && bodies[i]) { bodies[i].setBodyType(R.RigidBodyType.Dynamic, true); settled[i] = -1; slowSince[i] = -1; woken++; }
      byMoving[i] = 0;
      if (!free[i] || dv < 0.3 || time - lastHit[i] < 0.015) continue;
      lastHit[i] = time; const p = back(bodies[i].translation()), sp = dv / (1 + E);
      events.push({ t: time, kind: 'hit', p, speed: sp, energy: 0.5 * pieces[i].mass * sp * sp, mass: pieces[i].mass, size: 2 * rb[i], piece: i, material: 'glass' });
    }
    struck.length = 0;
    // let go the pieces whose time it is: from where the lift left them, with what the burst gave them
    while (next < pending.length && launch[pending[next]].t <= time + 1e-12) {
      const i = pending[next++], b = bodies[i], L = launch[i];
      b.setBodyType(R.RigidBodyType.Dynamic, true); for (let c = 0; c < b.numColliders(); c++) b.collider(c).setCollisionGroups(gPiece);
      b.setLinvel({ x: L.v[0] * K, y: L.v[1] * K, z: L.v[2] * K }, true); b.setAngvel({ x: L.w[0], y: L.w[1], z: L.w[2] }, true); b.enableCcd(true);
      free[i] = 1;
    }
    // every 32 steps: a piece out of the studio is gone; one at rest (slower than 5 cm/s and 1 rad/s for a tenth of a
    // second) is fixed where it lies
    if (steps % 32 === 0) for (let i = 0; i < pieces.length; i++) {
      const b = bodies[i]; if (!b || !free[i] || settled[i] >= 0 || died[i] < Infinity) continue;
      const [px, py, pz] = back(b.translation());
      if (studio && (px < studio.min[0] || px > studio.max[0] || pz < studio.min[2] || pz > studio.max[2] || py < studio.min[1])) { died[i] = time; world.removeRigidBody(b); bodies[i] = null; continue; }
      const v = b.linvel(), w = b.angvel();
      if (Math.hypot(v.x, v.y, v.z) / K >= 0.05 || Math.hypot(w.x, w.y, w.z) >= 1) { slowSince[i] = -1; continue; }
      if (slowSince[i] < 0) { slowSince[i] = time; continue; }
      if (time - slowSince[i] > 0.1) { b.setLinvel({ x: 0, y: 0, z: 0 }, false); b.setAngvel({ x: 0, y: 0, z: 0 }, false); b.setBodyType(R.RigidBodyType.Fixed, false); settled[i] = time; }
    }
    const rt = rate(time);
    if (time >= nextKeep - 1e-12) {
      const k = frameTimes.length; frameTimes.push(time);
      for (let i = 0; i < pieces.length; i++) { const b = bodies[i]; if (!b || (free[i] && (b.isSleeping() || (settled[i] >= 0 && settled[i] < time)))) continue; keep(i, k); }
      nextKeep = rt === Infinity ? time : time + 1 / rt;
    }
  }
  world.free(); queue.free?.();
  return { frameTimes, tracks, events, died, hulls, parts, colliders, woken, steps, settled: [...settled].filter(x => x >= 0).length, rest: pieces.map((_, i) => [...restP[i], ...restQ[i]]) };
}

// ---- the checks on a run's kept frames (the bake's and scenes/glass/bottle.ts's)
const qmat = q => { const [x, y, z, w] = q; return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]; };
const mmul = (A, Bm) => { const C = new Array(9); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) C[r * 3 + c] = A[r * 3] * Bm[c] + A[r * 3 + 1] * Bm[3 + c] + A[r * 3 + 2] * Bm[6 + c]; return C; };
const mT = A => [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]];
const mv = (A, v) => [A[0] * v[0] + A[1] * v[1] + A[2] * v[2], A[3] * v[0] + A[4] * v[1] + A[5] * v[2], A[6] * v[0] + A[7] * v[1] + A[8] * v[2]];
const segDist = (P, u, v) => { let d = Infinity; for (let i = 0, n = P.length / 2, j = n - 1; i < n; j = i++) { const ax = P[j * 2], ay = P[j * 2 + 1], ex = P[i * 2] - ax, ey = P[i * 2 + 1] - ay, L = ex * ex + ey * ey, s = L > 0 ? Math.min(1, Math.max(0, ((u - ax) * ex + (v - ay) * ey) / L)) : 0; d = Math.min(d, Math.hypot(u - ax - s * ex, v - ay - s * ey)); } return d; };

// each piece as the page draws it: points over its glass (its faces and through it, in its own frame at rest) and how far a
// point at rest (world) is inside it (< 0 outside): a wall piece's outline on the unrolled wall between its faces, the
// shoulder and neck and the base as their lathes (40 flat segments round)
export function drawnPieces(B, rest) {
  const { S, base, fr, pieces } = B, sh = shapeOf(S, fr), Rm = S.Rm, Ro = Rm + S.wall / 2, yMid = wallMid(sh), W = 2 * Math.PI * Rm, [X, T, Z] = base;
  const { ro: rO, ri: rI } = neckRadii(sh), yTop0 = yMid + fr.H / 2, H = S.H, yb = S.base + 0.002;
  const facet = (phi, nSeg) => { const seg = 2 * Math.PI / nSeg, f = ((phi % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), c = (Math.floor(f / seg) + 0.5) * seg; return Math.cos(seg / 2) / Math.cos(f - c); };
  const lathePts = (prof, out) => { for (const [r, y] of prof) for (let a = 0; a < LATHE; a++) { const f = a / LATHE * Math.PI * 2; out.push([X + r * Math.sin(f), T + y, Z + r * Math.cos(f)]); } };
  return pieces.map((pc, i) => {
    const R0 = rest[i], Rm0 = qmat(R0.q), toLocal = w => mv(mT(Rm0), [w[0] - R0.p[0], w[1] - R0.p[1], w[2] - R0.p[2]]), W0 = [];
    let depth;
    if (pc.kind === 'wall') {
      const P = Array.from(Float32Array.from(pc.poly)); let bb = [Infinity, Infinity, -Infinity, -Infinity];
      for (let k = 0; k < P.length; k += 2) bb = [Math.min(bb[0], P[k]), Math.min(bb[1], P[k + 1]), Math.max(bb[2], P[k]), Math.max(bb[3], P[k + 1])];
      const at = (u, v, r) => { const th = u / Rm; return [X + r * Math.sin(th), T + yMid + v, Z + r * Math.cos(th)]; };
      const uv = []; for (let u = bb[0] + 0.001; u < bb[2]; u += 0.002) for (let v = bb[1] + 0.001; v < bb[3]; v += 0.002) if (insidePoly(P, u, v)) uv.push([u, v]);
      for (let k = 0, n = P.length / 2; k < n; k++) { const j = (k + 1) % n, m = Math.max(1, Math.ceil(Math.hypot(P[j * 2] - P[k * 2], P[j * 2 + 1] - P[k * 2 + 1]) / 0.002)); for (let s = 0; s < m; s++) uv.push([P[k * 2] + (P[j * 2] - P[k * 2]) * s / m, P[k * 2 + 1] + (P[j * 2 + 1] - P[k * 2 + 1]) * s / m]); }
      for (const [u, v] of uv) { const ri = wallInner(sh, u, v); for (const r of [Ro, (Ro + ri) / 2, ri]) W0.push(at(u, v, r)); }
      depth = (x, y, z) => {
        const dx = x - X, dz = z - Z, r = Math.hypot(dx, dz); if (r > Ro) return -1;
        const u0 = Rm * Math.atan2(dx, dz), v = y - T - yMid;
        for (const u of [u0, u0 - W, u0 + W]) { if (u < bb[0] || u > bb[2] || v < bb[1] || v > bb[3] || !insidePoly(P, u, v)) continue; const ri = wallInner(sh, u, v); return r < ri ? -1 : Math.min(segDist(P, u, v), r - ri, Ro - r); }
        return -1;
      };
    } else if (pc.kind === 'neck') {
      const prof = latheProfile(sh, 2); lathePts(prof, W0);
      for (let k = 0; k < 14; k++) { const y = (prof[k][1] + prof[k + 1][1]) / 2; lathePts([[(rO(y) + rI(y)) / 2, y]], W0); }
      const roAt = y => (y > H - 0.004 ? S.neckR + 0.0015 * Math.min(1, (y - (H - 0.004)) / 0.002) : rO(y));
      depth = (x, y, z) => {
        const dx = x - X, dz = z - Z, r = Math.hypot(dx, dz), yy = y - T, phi = Math.atan2(dx, dz); let d = -1;
        if (yy >= yTop0 && yy <= H) {
          const f = facet(phi, LATHE), ro = roAt(yy) * f, ri = rI(yy) * f;
          if (r >= ri && r <= ro) { const c = 1 / Math.hypot(1, (roAt(yy + 1e-4) - roAt(yy - 1e-4)) / 2e-4); d = Math.min((ro - r) * c, (r - ri) * c, yy - yTop0, H - yy); }
        }
        return d;
      };
    } else {
      const prof = latheProfile(sh, 1); lathePts(prof, W0); lathePts([[S.R / 2, yb / 2], [S.R * 0.9, yb / 2], [S.R * 0.2, yb / 2]], W0);
      depth = (x, y, z) => {
        const dx = x - X, dz = z - Z, yy = y - T; if (yy < 0 || yy > yb) return -1;
        const f = facet(Math.atan2(dx, dz), LATHE), r = Math.hypot(dx, dz) / f, Rb = yy < 0.004 ? S.R - 0.004 + yy : S.R; if (r > Rb) return -1;
        const top = r >= S.Ri ? yb : r >= 0.4 * S.Ri ? yb - 0.002 + 0.002 * (r - 0.4 * S.Ri) / (0.6 * S.Ri) : yb - 0.0025 + 0.0005 * r / (0.4 * S.Ri);
        return yy > top ? -1 : Math.min((Rb - r) * f, yy, top - yy);
      };
    }
    const pts = new Float64Array(W0.length * 3); let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], rb = 0;
    W0.forEach((w, k) => { const l = toLocal(w); pts.set(l, k * 3); rb = Math.max(rb, Math.hypot(...l)); for (let j = 0; j < 3; j++) { lo[j] = Math.min(lo[j], w[j]); hi[j] = Math.max(hi[j], w[j]); } });
    return { pts, depth, lo, hi, rb, rest: R0, Rrest: Rm0 };
  });
}

// how far the pieces' drawn glass is inside one another's at the kept frames: each pair near enough, each piece's points
// in the other's frame at rest. -> { worst (m), at { t, a, b }, over (pair-frames deeper than `over`), pairs (pairs ever deeper),
// frames, deepest: [[a, b, m, t], ...] (each pair's deepest, the five deepest) }
export function pieceOverlaps(B, frameTimes, tracks, died = [], { over = 3e-4, early = 0.01 } = {}) {
  const n = B.pieces.length, rest = tracks.map(tr => ({ p: [tr.p[0], tr.p[1], tr.p[2]], q: [tr.p[3], tr.p[4], tr.p[5], tr.p[6]] })), D = drawnPieces(B, rest);
  const ptr = new Int32Array(n), cache = new Map(), deep = new Set(), byPair = new Map();
  let worst = 0, at = null, count = 0, evals = 0;
  const split = { early: { worst: 0, over: 0 }, late: { worst: 0, over: 0 } }, tSplit = B.head.tHit + early;
  const into = (a, b, M, o) => {
    const A = D[a], Bd = D[b], P = A.pts; let d = -1;
    for (let k = 0; k < P.length; k += 3) {
      const x = o[0] + M[0] * P[k] + M[1] * P[k + 1] + M[2] * P[k + 2]; if (x < Bd.lo[0] || x > Bd.hi[0]) continue;
      const y = o[1] + M[3] * P[k] + M[4] * P[k + 1] + M[5] * P[k + 2]; if (y < Bd.lo[1] || y > Bd.hi[1]) continue;
      const z = o[2] + M[6] * P[k] + M[7] * P[k + 1] + M[8] * P[k + 2]; if (z < Bd.lo[2] || z > Bd.hi[2]) continue;
      const e = Bd.depth(x, y, z); if (e > d) d = e;
    }
    return d;
  };
  for (let k = 0; k < frameTimes.length; k++) {
    const t = frameTimes[k], pose = [];
    for (let i = 0; i < n; i++) {
      const f = tracks[i].f; while (ptr[i] + 1 < f.length && f[ptr[i] + 1] <= k) ptr[i]++;
      const p = tracks[i].p, j = ptr[i] * 7; pose[i] = t >= (died[i] ?? Infinity) ? null : { p: [p[j], p[j + 1], p[j + 2]], R: qmat([p[j + 3], p[j + 4], p[j + 5], p[j + 6]]) };
    }
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
      const A = pose[a], Bp = pose[b]; if (!A || !Bp || Math.hypot(A.p[0] - Bp.p[0], A.p[1] - Bp.p[1], A.p[2] - Bp.p[2]) > D[a].rb + D[b].rb) continue;
      // b's points into a's rest frame and a's into b's: x = restP + Rrest Rnow^T (p + Rnow' s - pnow)
      const key = a * n + b, M1 = mmul(mmul(D[b].Rrest, mT(Bp.R)), A.R), o1 = (() => { const d = mv(mmul(D[b].Rrest, mT(Bp.R)), [A.p[0] - Bp.p[0], A.p[1] - Bp.p[1], A.p[2] - Bp.p[2]]); return [D[b].rest.p[0] + d[0], D[b].rest.p[1] + d[1], D[b].rest.p[2] + d[2]]; })();
      const c = cache.get(key);
      let dep;
      if (c && Math.hypot(o1[0] - c.o[0], o1[1] - c.o[1], o1[2] - c.o[2]) + Math.max(...M1.map((x, j) => Math.abs(x - c.M[j]))) * 3 * D[a].rb < 2e-5) dep = c.d;
      else {
        const M2 = mmul(mmul(D[a].Rrest, mT(A.R)), Bp.R), d2 = mv(mmul(D[a].Rrest, mT(A.R)), [Bp.p[0] - A.p[0], Bp.p[1] - A.p[1], Bp.p[2] - A.p[2]]), o2 = [D[a].rest.p[0] + d2[0], D[a].rest.p[1] + d2[1], D[a].rest.p[2] + d2[2]];
        dep = Math.max(into(a, b, M1, o1), into(b, a, M2, o2)); evals++;
        cache.set(key, { o: o1, M: M1, d: dep });
      }
      if (dep > worst) { worst = dep; at = { t, a, b }; }
      if (dep > over) { count++; deep.add(key); }
      const sp = t < tSplit ? split.early : split.late; if (dep > sp.worst) sp.worst = dep; if (dep > over) sp.over++;
      if (dep > 0 && !(byPair.get(key)?.[2] >= dep)) byPair.set(key, [a, b, dep, t]);
    }
  }
  return { worst, at, over: count, pairs: deep.size, frames: frameTimes.length, evals, ...split, deepest: [...byPair.values()].sort((x, y) => y[2] - x[2]).slice(0, 5) };
}

// the head against the bottle (head.js): how far any piece's drawn glass is inside the head's steel or its gasket, at every
// kept frame and every 1/4000 s from the start; from the seat on, how far the finish's top is from the gasket's underside
// (and off the head's axis). -> { into (m, < 0 clear), at { t, piece }, gap, gapAt, off, times }
export function headChecks(B, frameTimes, tracks, died = [], { step = 1 / 4000, end = Infinity } = {}) {
  const hd = B.head, HS = hd.shape, n = B.pieces.length, rest = tracks.map(tr => ({ p: [tr.p[0], tr.p[1], tr.p[2]], q: [tr.p[3], tr.p[4], tr.p[5], tr.p[6]] })), D = drawnPieces(B, rest);
  const pl = shardTracks(B.pieces.map((_, i) => ({ born: 0, died: died[i] ?? Infinity })), tracks, frameTimes);
  const neck = B.pieces.findIndex(p => p.kind === 'neck'), N0 = rest[neck], top = mv(mT(qmat(N0.q)), [B.base[0] - N0.p[0], B.base[1] + B.S.H - N0.p[1], B.base[2] - N0.p[2]]);
  const tEnd = Math.min(end, frameTimes[frameTimes.length - 1]), times = new Set(frameTimes.filter(t => t <= tEnd)); for (let k = 0; k * step <= tEnd + 1e-12; k++) times.add(k * step);
  const P = [0, 0, 0], Q = [0, 0, 0, 1], reach = Math.hypot(HS.R, HS.body + HS.stem.h + HS.carrier.bottom);
  let into = -Infinity, at = null, gap = 0, gapAt = 0, off = 0;
  for (const t of [...times].sort((a, b) => a - b)) {
    const h = headAt(hd, t), cy = h.y + (HS.body + HS.stem.h - HS.carrier.bottom) / 2;
    for (let i = 0; i < n; i++) {
      if (!pl.pose(i, t, P, Q) || Math.hypot(P[0] - hd.axis[0], P[1] - cy, P[2] - hd.axis[1]) > D[i].rb + reach) continue;
      const M = qmat(Q), pts = D[i].pts;
      for (let k = 0; k < pts.length; k += 3) { const w = mv(M, [pts[k], pts[k + 1], pts[k + 2]]), d = insideHead(hd, t, [P[0] + w[0], P[1] + w[1], P[2] + w[2]]); if (d > into) { into = d; at = { t, piece: i }; } }
    }
    if (t >= hd.tSeat && pl.pose(neck, t, P, Q)) { const w = mv(qmat(Q), top), g = Math.abs(P[1] + w[1] - (h.y - h.gasket)); if (g > gap) { gap = g; gapAt = t; } off = Math.max(off, Math.hypot(P[0] + w[0] - hd.axis[0], P[2] + w[2] - hd.axis[1])); }
  }
  return { into, at, gap, gapAt, off, times: times.size };
}

// how close any piece comes to what stands behind the frame (softboxBoxes): its sphere round its centre (its glass's
// farthest point from it) along its kept path, every 5 mm of it; where that sphere reaches a box, how far the drawn glass
// is inside it at the kept frames -> { clear (m: < 0 the sphere inside), at { t, piece }, into (m: < 0 clear), intoAt }
export function boxClearance(B, frameTimes, tracks, died = [], boxes) {
  const rb = pieceHulls(B).map(h => { let r = 0; for (let k = 0; k < h.length; k += 3) r = Math.max(r, Math.hypot(h[k], h[k + 1], h[k + 2])); return r; });
  const dBox = (p, b) => Math.hypot(...[0, 1, 2].map(k => Math.max(b.min[k] - p[k], 0, p[k] - b.max[k])));
  let clear = Infinity, at = null; const near = new Set();
  tracks.forEach((tr, i) => {
    for (let r = 0; r + 1 < tr.f.length; r++) {
      if (frameTimes[tr.f[r]] >= (died[i] ?? Infinity)) break;
      const a = [tr.p[r * 7], tr.p[r * 7 + 1], tr.p[r * 7 + 2]], b = [tr.p[r * 7 + 7], tr.p[r * 7 + 8], tr.p[r * 7 + 9]], m = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 0.005));
      for (let s = 0; s <= m; s++) { const p = a.map((x, k) => x + (b[k] - x) * s / m); for (const bx of boxes) { const d = dBox(p, bx) - rb[i]; if (d < clear) { clear = d; at = { t: frameTimes[tr.f[r]], piece: i }; } if (d < 0) near.add(i); } }
    }
  });
  let into = -Infinity, intoAt = null;
  if (near.size) {
    const rest = tracks.map(tr => ({ p: [tr.p[0], tr.p[1], tr.p[2]], q: [tr.p[3], tr.p[4], tr.p[5], tr.p[6]] })), D = drawnPieces(B, rest);
    const depth = (p, b) => { const o = [0, 1, 2].map(k => Math.max(b.min[k] - p[k], p[k] - b.max[k])); return o[0] <= 0 && o[1] <= 0 && o[2] <= 0 ? -Math.max(...o) : -Math.hypot(...o.map(x => Math.max(x, 0))); };
    for (const i of near) {
      const tr = tracks[i];
      for (let r = 0; r < tr.f.length; r++) {
        if (frameTimes[tr.f[r]] >= (died[i] ?? Infinity)) break;
        const P = [tr.p[r * 7], tr.p[r * 7 + 1], tr.p[r * 7 + 2]], M = qmat([tr.p[r * 7 + 3], tr.p[r * 7 + 4], tr.p[r * 7 + 5], tr.p[r * 7 + 6]]), pts = D[i].pts;
        if (!boxes.some(bx => dBox(P, bx) < D[i].rb)) continue;
        for (let k = 0; k < pts.length; k += 3) { const w = mv(M, [pts[k], pts[k + 1], pts[k + 2]]), q = [P[0] + w[0], P[1] + w[1], P[2] + w[2]]; for (const bx of boxes) { const d = depth(q, bx); if (d > into) { into = d; intoAt = { t: frameTimes[tr.f[r]], piece: i }; } } }
      }
    }
  }
  return { clear, at, into, intoAt };
}

// the bake's kept frames (bake-bottle.mjs: times.bin, tracks.bin, poses.bin)
// the burst's kinetic energy kept: the free pieces' (½ m v², v from their kept frames over [from, from + span] after the
// burst) against what they were let go with -> { launch, kept (J), share }
export function wallEnergy(B, frameTimes, tracks, { from = 0.002, span = 0.001 } = {}) {
  const tH = B.head.tHit, kA = frameTimes.findIndex(t => t >= tH + from - 1e-9), kB = frameTimes.findIndex(t => t >= tH + from + span - 1e-9);
  const at = (tr, k) => { let j = -1; for (let q = 0; q < tr.f.length && tr.f[q] <= k; q++) j = q; return [tr.p[j * 7], tr.p[j * 7 + 1], tr.p[j * 7 + 2]]; };
  let launch = 0, kept = 0;
  B.pieces.forEach((pc, i) => {
    const L = B.launch[i]; if (L.held) return;
    const a = at(tracks[i], kA), b = at(tracks[i], kB), d = frameTimes[kB] - frameTimes[kA], v = [0, 1, 2].map(j => (b[j] - a[j]) / d);
    launch += 0.5 * pc.mass * (L.v[0] ** 2 + L.v[1] ** 2 + L.v[2] ** 2); kept += 0.5 * pc.mass * (v[0] ** 2 + v[1] ** 2 + v[2] ** 2);
  });
  return { launch, kept, share: kept / launch };
}
export function readTracks(dir) {
  const f32 = f => { const b = readFileSync(resolve(dir, f)); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); };
  const b = readFileSync(resolve(dir, 'tracks.bin')), TR = new Int32Array(b.buffer, b.byteOffset, b.byteLength / 4), PO = f32('poses.bin');
  const tracks = []; let r = 1, q = 0;
  for (let i = 0; i < TR[0]; i++) { const n = TR[r++], f = Array.from(TR.subarray(r, r + n)); r += n; tracks.push({ f, p: Float32Array.from(PO.subarray(q, q + n * 7)) }); q += n * 7; }
  return { frameTimes: Array.from(f32('times.bin')), tracks };
}
