// STAGE's placeholders: until a station's solver module lands, its target is cut into Voronoi pieces by Daedala's fracture
// (finer where the ball strikes) and struck by the ball in the rigid solver (Rapier: tools/stage/bake-placeholders.mjs),
// the pieces of a target glued into one body that a contact pushing harder than the glue holds breaks off. This is not the
// material's real fracture (that is the solvers' work); it is there so the page works end to end from the start.
//
// The cut: seeds half spread over the target, half packed toward the impact point (density falling off with distance), so
// the pieces are small where the ball goes through. A pane's seeds lie in its mid-plane, so every piece runs through the
// pane's thickness, as glass shards do. Wood is cut in a space squeezed along the grain (GRAIN_SQUEEZE times) and stretched
// back, so its pieces are long along the grain: splinters. A brick wall is bricks in stretcher bond, each its own glued
// body, the bricks resting on each other unglued (dry: no mortar in the placeholder).
//
//   npm test        (the cut's checks)
import { graph } from 'daedala';
import { readFileSync } from 'node:fs';

// the layout as it is now (the Gauntlet's alignment rewrites it station by station as the chain runs)
const readLabFile = () => JSON.parse(readFileSync(new URL('../../web/src/shared/lab.json', import.meta.url), 'utf8'));
const LAB = readLabFile();
export const GRAIN_SQUEEZE = 4;

// per station: seeds, how many of them gather at the impact, how tightly (m), the grain's axis (wood), the glue (N, a
// contact force: chosen so the ball's blow breaks pieces off and a piece's drop onto its table does not; the rigid solver's
// force is an impulse over its 50 us step), density (kg/m^3, handbook values)
export const PLACEHOLDER: Record<string, any> = {
  annealed: { seeds: 110, near: 0.65, spread: 0.07, glue: 3e3, density: 2500, mat: 'annealed glass' },
  tempered: { seeds: 420, near: 0.15, spread: 0.2, glue: 2e2, density: 2500, mat: 'tempered glass' },
  laminated: { seeds: 110, near: 0.65, spread: 0.07, glue: 3e3, density: 2500, mat: 'laminated glass' },
  plate: { seeds: 26, near: 0.5, spread: 0.06, glue: 1e4, density: 2300, mat: 'ceramic' },
  'wood-side': { seeds: 80, near: 0.6, spread: 0.05, glue: 2e4, density: 480, mat: 'wood', grain: 1 },
  sheet: { seeds: 36, near: 0.8, spread: 0.03, minSep: 0.008, glue: 3e4, density: 2700, mat: 'sheet metal' },
  ice: { seeds: 50, near: 0.6, spread: 0.04, glue: 2e4, density: 917, mat: 'ice' },
  'wood-end': { seeds: 40, near: 0.5, spread: 0.04, glue: 3e4, density: 480, mat: 'wood', grain: 0 },
  brick: { seeds: 26, near: 0.5, spread: 0.04, glue: 6e4, density: 1900, mat: 'clay brick' },
  concrete: { seeds: 60, near: 0.6, spread: 0.04, glue: 5e4, density: 2400, mat: 'concrete' },
  wall: { seeds: 3, near: 0, spread: 0.05, glue: 4e4, density: 1900, mat: 'brick wall', brick: [0.215, 0.065, 0.1025], joint: 0.01 },
};

const rng = (seed: number) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

// The target's solid, in world coordinates, squeezed along the grain for wood; parts: 0, or one per brick in the wall
export const targetCode = ({ params: p }: any) => {
  const s = p.station, c = s.centre, lo = s.target.min, hi = s.target.max, P: number[] = [], polys: number[][] = [], part: number[] = [];
  const sq = p.grain === undefined ? [1, 1, 1] : [0, 1, 2].map(k => (k === p.grain ? 1 / p.squeeze : 1));
  const boxAt = (a: number[], b: number[], k: number) => {
    const o = P.length / 3;
    for (let i = 0; i < 8; i++) P.push((i & 1 ? b[0] : a[0]) * sq[0], (i & 2 ? b[1] : a[1]) * sq[1], (i & 4 ? b[2] : a[2]) * sq[2]);
    for (const f of [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]) { polys.push(f.map(v => v + o)); part.push(k); }
  };
  if (s.target.kind === 'plate') {
    // a disc, its face to the ball (axis along x), 32 sides
    const R = (hi[1] - lo[1]) / 2, t = 0.008, n = 32, o = 0;
    for (const x of [-t / 2, t / 2]) for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; P.push(c[0] + x, c[1] + Math.cos(a) * R, c[2] + Math.sin(a) * R); }
    polys.push([...Array(n).keys()].reverse().map(i => i + o)); part.push(0);
    polys.push([...Array(n).keys()].map(i => i + n)); part.push(0);
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; polys.push([i, j, j + n, i + n]); part.push(0); }
  } else if (s.target.kind === 'wall') {
    // stretcher bond: courses of bricks, each course offset by half a brick
    const [bl, bh, bw] = p.brick, J = p.joint, W = hi[2] - lo[2], H = hi[1] - lo[1];
    const courses = Math.floor(H / (bh + J)); let k = 0;
    for (let r = 0; r < courses; r++) {
      const y0 = c[1] + lo[1] + r * (bh + J), off = r % 2 ? (bl + J) / 2 : 0;
      for (let z = lo[2] - off; z < hi[2] - 0.02; z += bl + J) {
        const z0 = Math.max(z, lo[2]), z1 = Math.min(z + bl, hi[2]);
        if (z1 - z0 < 0.04) continue;
        boxAt([c[0] - bw / 2, y0, c[2] + z0], [c[0] + bw / 2, y0 + bh, c[2] + z1], k++);
      }
    }
    void W;
  } else boxAt([c[0] + lo[0], c[1] + lo[1], c[2] + lo[2]], [c[0] + hi[0], c[1] + hi[1], c[2] + hi[2]], 0);
  return { P, polys, primAttribs: { part: { type: 'i32', data: part } } };
};

// the seeds: spread over the target and gathered at the impact (in the same squeezed space)
export const seedCode = ({ params: p, detail }: any) => {
  const s = p.station, c = s.centre, lo = s.target.min, hi = s.target.max, r = rng(p.seed), P: number[] = [];
  const sq = p.grain === undefined ? [1, 1, 1] : [0, 1, 2].map(k => (k === p.grain ? 1 / p.squeeze : 1));
  const thin = hi[0] - lo[0] < 0.012 || s.target.kind === 'plate';   // a pane or a plate: seeds in its mid-plane
  const disc = s.target.kind === 'plate', R = (hi[1] - lo[1]) / 2;
  // no two seeds closer than minSep (m): no slivers (a sliver of a 4 mm pane is lost to float32 at a metre from the origin)
  const minSep = p.minSep ?? 0.006, far = (q: number[]) => { for (let i = 0; i < P.length; i += 3) { const dx = P[i] / sq[0] - q[0], dy = P[i + 1] / sq[1] - q[1], dz = P[i + 2] / sq[2] - q[2]; if (dx * dx + dy * dy + dz * dz < minSep * minSep) return false; } return true; };
  const imp = s.impact;
  const inside = (q: number[]) => q[0] > c[0] + lo[0] && q[0] < c[0] + hi[0] && q[1] > c[1] + lo[1] && q[1] < c[1] + hi[1] && q[2] > c[2] + lo[2] && q[2] < c[2] + hi[2];
  let near = 0;
  if (s.target.kind === 'wall') {
    // a few seeds in every brick (cut separately by part), more near the impact
    for (const b of p.bricks) { const n = Math.max(1, Math.round(p.seeds * (1 + 3 * Math.exp(-((b[1] - imp[1]) ** 2 + (b[2] - imp[2]) ** 2) / 0.04)))); for (let i = 0; i < n; i++) P.push((b[0] + (r() - 0.5) * 0.08) * sq[0], (b[1] + (r() - 0.5) * 0.05) * sq[1], (b[2] + (r() - 0.5) * 0.18) * sq[2]); }
  } else {
    let tries = 0;
    while (P.length / 3 < p.seeds && tries++ < p.seeds * 50) {
      let q: number[];
      if (r() < p.near) {
        // gathered: a distance from the impact falling off (r^2 of a uniform), any direction across the target
        const d = p.spread * (r() ** 1.6) * 3, a = r() * Math.PI * 2, b = Math.acos(2 * r() - 1);
        q = [imp[0] + (thin ? 0 : Math.cos(b) * d * 0.6), imp[1] + Math.sin(b) * Math.cos(a) * d, imp[2] + Math.sin(b) * Math.sin(a) * d];
        if (thin) q = [imp[0], imp[1] + Math.cos(a) * d, imp[2] + Math.sin(a) * d];
      } else q = [c[0] + lo[0] + r() * (hi[0] - lo[0]), c[1] + lo[1] + r() * (hi[1] - lo[1]), c[2] + lo[2] + r() * (hi[2] - lo[2])];
      if (thin) q[0] = c[0] + (lo[0] + hi[0]) / 2;
      if (!inside(q) || (disc && Math.hypot(q[1] - c[1], q[2] - c[2]) > R * 0.97) || !far(q)) continue;
      P.push(q[0] * sq[0], q[1] * sq[1], q[2] * sq[2]);
    }
  }
  for (let i = 0; i < P.length; i += 3) if (Math.hypot(P[i] / sq[0] - imp[0], P[i + 1] / sq[1] - imp[1], P[i + 2] / sq[2] - imp[2]) < p.spread * 1.5) near++;
  detail.seeds = { count: P.length / 3, near };
  return { P };
};

// unsqueeze the pieces (wood): every point back to its place, the pieces' centres too
export const unsqueezeCode = ({ input, params: p }: any) => {
  const g = input(1).geo, n = g.pointCount, P = Float32Array.from(g.P), k = p.grain;
  if (k !== undefined) for (let i = 0; i < n; i++) P[i * 3 + k] *= p.squeeze;
  const polys: number[][] = [];
  for (let q = 0; q < g.primCount; q++) { const a = g.primStart[q], b = g.primStart[q + 1], poly: number[] = []; for (let v = a; v < b; v++) poly.push(g.vertPoint[v]); polys.push(poly); }
  const piece = Array.from(g.prims.data('piece')), inside = Array.from(g.prims.data('inside')), part = Array.from(g.prims.data('part'));
  return { P, polys, primAttribs: { piece: { type: 'i32', data: piece }, inside: { type: 'i32', data: inside }, part: { type: 'i32', data: part } } };
};

// the bricks' centres of a wall (for its seeds)
function wallBricks(s: any, P: any) {
  const [bl, bh, bw] = P.brick, J = P.joint, c = s.centre, lo = s.target.min, hi = s.target.max, out: number[][] = [];
  const courses = Math.floor((hi[1] - lo[1]) / (bh + J));
  for (let r = 0; r < courses; r++) {
    const y0 = c[1] + lo[1] + r * (bh + J), off = r % 2 ? (bl + J) / 2 : 0;
    for (let z = lo[2] - off; z < hi[2] - 0.02; z += bl + J) { const z0 = Math.max(z, lo[2]), z1 = Math.min(z + bl, hi[2]); if (z1 - z0 < 0.04) continue; out.push([c[0], y0 + bh / 2, c[2] + (z0 + z1) / 2]); }
  }
  void bw;
  return out;
}

export function buildPlaceholder(g: any, id: string, lab: any = readLabFile()) {
  const s = lab.stations.find((x: any) => x.id === id), P = PLACEHOLDER[id];
  const common = { station: s, grain: P.grain, squeeze: GRAIN_SQUEEZE };
  const solid = g.generate(`${id}_solid`, { code: targetCode, params: { ...common, brick: P.brick, joint: P.joint } });
  const seeds = g.generate(`${id}_seeds`, { code: seedCode, params: { ...common, seeds: P.seeds, near: P.near, spread: P.spread, minSep: P.minSep, seed: 7 + s.order, bricks: s.target.kind === 'wall' ? wallBricks(s, P) : [] } });
  const cut = g.fracture(`${id}_cut`, [solid, seeds], { by: 'part', neighbours: 40 });
  const pieces = g.generate(`${id}_pieces`, [cut], { code: unsqueezeCode, params: { grain: P.grain, squeeze: GRAIN_SQUEEZE } });
  return { solid, seeds, cut, pieces, station: s, P };
}

export const PLACEHOLDER_IDS = LAB.stations.map((s: any) => s.id).filter((id: string) => PLACEHOLDER[id]);

export default graph('placeholders', g => {
  const outs: any[] = [];
  for (const id of PLACEHOLDER_IDS) {
    const { cut, pieces, seeds, P } = buildPlaceholder(g, id);
    g.assert(`${id}_cut_closed`, cut, { expect: ['mesh.openEdges == 0', 'approx(detail.fracture.piecesVolume, detail.fracture.volume, 1e-3)', 'detail.fracture.emptyCells == 0', `detail.fracture.pieces >= ${Math.min(P.seeds, 8)}`], values: ['detail.fracture.pieces', 'detail.fracture.volume', 'detail.fracture.piecesVolume'] });
    g.assert(`${id}_seeded`, seeds, { expect: [`points >= ${Math.floor(P.seeds * 0.9)}`], values: ['points', 'detail.seeds'] });
    outs.push(pieces);
  }
  g.output(...outs);
});
