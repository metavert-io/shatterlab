// The bottle's glass as the page draws it. One source for the page (bottle.js draws these surfaces), the bake
// (tools/glass/bottle-run.mjs: each piece's collision shape is made of hulls of them) and the check (scenes/glass/bottle.ts:
// how far one piece's glass is inside another's).
// sh: the bake's meta.shape { R, Ri, wall, body, shoulder, neckR, ri, H, baseT, Rm, Hwall } (metres, from the base's foot).
//   wallMid(sh) -> the height of the wall's middle (v = 0 there; u is round it at the mean radius, from the front)
//   wallExtra(sh, u, v), wallInner(sh, u, v) -> how much thicker the wall is there, and the radius of its inside face
//   wallOutline(THREE, poly) -> { n, area, idx(k), shape, tris }: a wall piece's outline counter-clockwise (shape[k] is the
//     poly's corner idx(k)), cut into triangles (tris: { A, B, C, m }, each to be cut m ways, to 4 mm)
//   wallCells(tri, fn) -> calls fn(i2, j2, [[q0, q1, q2], ...]) for each cell of a triangle's lattice, in the order drawn
//   neckRadii(sh) -> { ro(y), ri(y) }: the shoulder and neck's outside and inside radius
//   latheProfile(sh, kind) -> [[r, y], ...]: the base (kind 1) or the shoulder and neck (2) as LatheGeometry takes them
//   LATHE: their segments round
export const LATHE = 40;
export const wallMid = sh => sh.baseT + 0.002 + sh.Hwall / 2;

// the glass's thickness as a blown bottle's varies (chosen, from photographs and the tolerances of container glass): the
// outside the mould's, smooth; the inside free, a quarter thicker or thinner here and there round the bottle and up it,
// and heavier toward the heel (nine tenths again at the bottom, over the first centimetre or so). The mean stays the
// wall the burst was worked out for.
export function wallExtra(sh, u, v) {
  const t = sh.wall, Rm = sh.Rm, vBot = -sh.Hwall / 2;
  return t * (0.12 * Math.sin(u / Rm * 3 + 1.3) + 0.07 * Math.sin(u / Rm * 5 + v * 40) + 0.1 * Math.sin(v * 23 + 0.7) + 0.9 * Math.exp(-(v - vBot) / 0.012) - 0.9 * 0.012 / sh.Hwall);
}
export const wallInner = (sh, u, v) => sh.Rm - sh.wall / 2 - wallExtra(sh, u, v);

export function wallOutline(THREE, P) {
  const n = P.length / 2;
  let area = 0; for (let k = 0; k < n; k++) { const j = (k + 1) % n; area += P[k * 2] * P[j * 2 + 1] - P[j * 2] * P[k * 2 + 1]; }
  const ccw = area >= 0, idx = k => (ccw ? k : n - 1 - k);
  const shape = []; for (let k = 0; k < n; k++) shape.push(new THREE.Vector2(P[idx(k) * 2], P[idx(k) * 2 + 1]));
  const tris = THREE.ShapeUtils.triangulateShape(shape.slice(), []).map(([a, b, c]) => {
    const A = shape[a], B = shape[b], C = shape[c], L = Math.max(A.distanceTo(B), B.distanceTo(C), C.distanceTo(A));
    return { A, B, C, m: Math.max(1, Math.ceil(L / 0.004)) };
  });
  return { n, area, idx, shape, tris };
}
// each triangle cut small enough (4 mm) to lie on the curve
export function wallCells({ A, B, C, m }, fn) {
  const at = (i2, j2) => [A.x + (B.x - A.x) * i2 / m + (C.x - A.x) * j2 / m, A.y + (B.y - A.y) * i2 / m + (C.y - A.y) * j2 / m];
  for (let i2 = 0; i2 < m; i2++) for (let j2 = 0; j2 < m - i2; j2++) {
    const tris = [[at(i2, j2), at(i2 + 1, j2), at(i2, j2 + 1)]];
    if (i2 + j2 < m - 1) tris.push([at(i2 + 1, j2), at(i2 + 1, j2 + 1), at(i2, j2 + 1)]);
    fn(i2, j2, tris);
  }
}

export function neckRadii(sh) {
  const s = y => { const a = Math.max(0, (y - sh.body) / sh.shoulder); return (1 - Math.cos(a * Math.PI)) / 2; };
  return {
    ro: y => (y < sh.body + sh.shoulder ? sh.R + (sh.neckR - sh.R) * s(y) : sh.neckR),
    ri: y => (y < sh.body + sh.shoulder ? sh.Ri + (sh.ri - sh.Ri) * s(y) : sh.ri),
  };
}
// the base (a thick disc with its heel) or the shoulder and neck: surfaces of revolution, whole
export function latheProfile(sh, kind) {
  const yTop0 = wallMid(sh) + sh.Hwall / 2, prof = [];
  if (kind === 1) { const yb = sh.baseT + 0.002; prof.push([0.0001, 0], [sh.R - 0.004, 0], [sh.R, 0.004], [sh.R, yb], [sh.Ri, yb], [sh.Ri * 0.4, yb - 0.002], [0.0001, yb - 0.0025]); }
  else {
    const { ro, ri } = neckRadii(sh), Ys = [];
    for (let k = 0; k <= 14; k++) Ys.push(yTop0 + (sh.H - 0.004 - yTop0) * k / 14);
    for (const y of Ys) prof.push([ro(y), y]);
    prof.push([sh.neckR + 0.0015, sh.H - 0.002], [sh.neckR + 0.0015, sh.H], [sh.ri, sh.H]);
    for (const y of Ys.slice().reverse()) prof.push([ri(y), y]);
    prof.push([ro(yTop0), yTop0]);
  }
  return prof;
}
