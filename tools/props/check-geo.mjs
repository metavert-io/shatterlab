// node --import ./tools/register.mjs tools/props/check-geo.mjs: the props' rounded boxes (web/src/props/geo.js) against
// Daedala's bevel op on the same boxes (width = the radius, the same segments: a round profile, sphere-octant corners).
// The page cannot run the op (Daedala's geometry module reads Node's Buffer), so it builds the profile itself; this checks
// the two agree: area and volume within 0.5 % (the facets' own error is about 0.1-0.3 % at 2-3 segments), and the props'
// mesh closed and wound outward. Exit 1 on a miss.
import * as THREE from 'three';
import { registry, Geometry } from 'daedala';
import { use, rbox } from '../../web/src/props/geo.js';
use(THREE);
const box = (sx, sy, sz) => {
  const P = new Float32Array([-1, -1, -1, 1, -1, -1, 1, 1, -1, -1, 1, -1, -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1].map((v, i) => v * [sx, sy, sz][i % 3] / 2));
  const g = Geometry.fromPositions(P);
  return g.setPolys([[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [0, 4, 7, 3]]);
};
async function bevelOp(g, width, segments) {
  const op = registry.get('bevel'), s = { width, segments, angle: 30 };
  for (const [k, v] of Object.entries(op.settings)) if (!(k in s) && "default" in v) s[k] = v.default;
  const out = await op.cook({ node: 'check', op: 'bevel', fail: (c, m) => { throw new Error(`${c}: ${m}`); }, log() {}, report() {} }, [g], s);
  let A = 0, V = 0; const P = out.P;
  for (let p = 0; p < out.primCount; p++) {
    const s0 = out.primStart[p], e = out.primStart[p + 1], a = out.vertPoint[s0] * 3;
    for (let v = s0 + 1; v + 1 < e; v++) { const i = out.vertPoint[v] * 3, j = out.vertPoint[v + 1] * 3; [A, V] = tri(A, V, P, a, i, j); }
  }
  return { A, V };
}
function tri(A, V, P, a, b, c) {
  const u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], w = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
  A += Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2;
  V += (P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c])) / 6;
  return [A, V];
}
let bad = 0;
for (const [w, h, d, r, seg] of [[0.24, 0.04, 0.24, 0.003, 3], [0.48, 0.79, 0.38, 0.005, 2], [0.025, 0.22, 0.22, 0.003, 2], [0.06, 0.08, 0.04, 0.004, 2]]) {
  const ref = await bevelOp(box(w, h, d), r, seg);
  const g = rbox(w, h, d, { r, seg }), P = g.attributes.position.array, I = g.index.array, N = g.attributes.normal.array;
  let A = 0, V = 0, flipped = 0;
  for (let k = 0; k < I.length; k += 3) {
    [A, V] = tri(A, V, P, I[k] * 3, I[k + 1] * 3, I[k + 2] * 3);
    const a = I[k] * 3, b = I[k + 1] * 3, c = I[k + 2] * 3, u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], v = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    if (Math.hypot(...n) > 1e-14 && n[0] * (N[a] + N[b] + N[c]) + n[1] * (N[a + 1] + N[b + 1] + N[c + 1]) + n[2] * (N[a + 2] + N[b + 2] + N[c + 2]) < 0) flipped++;
  }
  const dA = Math.abs(A / ref.A - 1), dV = Math.abs(V / ref.V - 1), ok = dA < 0.005 && dV < 0.005 && flipped === 0;
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'MISS'} box ${w} x ${h} x ${d}, r ${r}, ${seg} segments: area ${(A * 1e4).toFixed(3)} cm2 vs the bevel op's ${(ref.A * 1e4).toFixed(3)} (${(dA * 100).toFixed(3)} %), volume ${(V * 1e6).toFixed(3)} vs ${(ref.V * 1e6).toFixed(3)} cm3 (${(dV * 100).toFixed(3)} %), faces turned in ${flipped}`);
}
process.exit(bad ? 1 : 0);
