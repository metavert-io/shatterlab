// BONDS's photographed materials: Poly Haven's CC0 sets (polyhaven.com) named in tools/assets/BONDS.json, fetched and packed
// by tools/fetch-assets.mjs, loaded through the page's shared loader (web/src/shared/assets.js: colour, OpenGL normal,
// ORM = R ambient occlusion, G roughness, B metalness). Loaded under the loading bar; a set that was not fetched is null and
// its material keeps its procedural look, so a page without the assets still runs.
//   const T = await bondsTextures(THREE);   T.brick?.map, T.brick.normalMap, T.brick.orm; T.cells (the brick cells)
// The brick set is a running-bond wall photographed flat: brick-cells.json holds the whole bricks found in it (their uv
// rectangles), and each of our bricks takes one of them (cellOf: by the brick's number, so neighbours along a course and
// above it never take the same one; mirrored by another hash), so no two neighbours repeat.
import { isPlain } from './look.js';
import CELLS from './brick-cells.json' with { type: 'json' };

export const SETS = { brick: 'bonds_brick', mortar: 'bonds_mortar', clay: 'bonds_clay', steel: 'bonds_steel', concrete: 'bonds_concrete', broken: 'bonds_concrete_broken', rebar: 'bonds_rebar', painted: 'bonds_painted' };

let loaded = null;
export function bondsTextures(THREE) {
  if (isPlain()) return Promise.resolve({});
  if (loaded) return loaded;
  loaded = (async () => {
    // (the shared loader imported dynamically, as every role's module does: a module of its own in the build)
    const { materialMaps } = await import('../shared/assets.js'), out = {};
    await Promise.all(Object.entries(SETS).map(async ([k, name]) => { const m = await materialMaps(THREE, name); out[k] = m?.ok && m.normalMap && m.orm ? m : null; }));
    if (out.brick) out.cells = cellTexture(THREE);
    return out;
  })();
  return loaded;
}

// the cells as a small float texture: texel i = [u0, v0, u1, v1] in three.js's uv (v up: the photograph's rows flipped)
function cellTexture(THREE) {
  const R = CELLS.rects, d = new Float32Array(R.length * 4);
  R.forEach(([u0, v0, u1, v1], i) => d.set([u0, 1 - v1, u1, 1 - v0], i * 4));
  const t = new THREE.DataTexture(d, R.length, 1, THREE.RGBAFormat, THREE.FloatType);
  t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
  return { texture: t, count: R.length };
}
// a brick's cell: its index (37 is prime to the count, so bricks k and k + 1, or a course apart, differ) and two mirror bits
export function cellOf(brick, count = CELLS.rects.length) {
  const b = Math.max(0, Math.round(brick)), h = Math.sin(b * 78.233 + 1.7) * 43758.5453, r = h - Math.floor(h);
  return ((b * 37 + 11) % count) * 4 + (r < 0.5 ? 0 : 1) + (((r * 4) % 1) < 0.5 ? 0 : 2);
}

// A photographed set across a surface in 3D, from where each point stood (rest, m) and its normal there (nL): sampled in the
// axis plane the surface faces most, `scale` tiles a metre. Gives its colour, its ORM and its normal map turned into that
// frame (a direction in the rest frame: turn it with the piece), the map's bumps scaled by `strength`.
export function planarSet(TSL, set, rest, nL, scale, strength = 1) {
  const { abs, select, vec3, texture, normalize, dot } = TSL;
  const p = rest.mul(scale), a = abs(nL), X = a.x.greaterThan(a.y).and(a.x.greaterThan(a.z)), Y = a.y.greaterThan(a.z);
  const uv = select(X, p.zy, select(Y, p.xz, p.xy));
  const t0 = select(X, vec3(0, 0, 1), vec3(1, 0, 0)), b0 = select(Y.and(X.not()), vec3(0, 0, 1), vec3(0, 1, 0));
  const t = normalize(t0.sub(nL.mul(dot(nL, t0)))), b = normalize(b0.sub(nL.mul(dot(nL, b0))));
  const m = texture(set.normalMap, uv).xyz.mul(2).sub(1);
  return { a: texture(set.map, uv).rgb, orm: texture(set.orm, uv).rgb, n: normalize(t.mul(m.x.mul(strength)).add(b.mul(m.y.mul(strength))).add(nL.mul(m.z))) };
}

// Sheet metal from where each point stood (attribute rest): a deforming shell has no UVs, so the steel set (Poly Haven's
// plate) is read across the sheet's plane at rest (axes: its rest box's two longest axes, scale tiles a metre).
//   rolledSteel: cold-rolled steel: grey, its roughness the set's (rough0 to rough1), its mill finish's light mottling
//   brushedAluminium (a can's body, axis y): the set's roughness stretched along the axis into the drawn can's fine
//     streaks, in its roughness and a little in its colour; `paint` (0..1, a node) its lacquered band, under a clearcoat
const LUMA = [0.3, 0.59, 0.11];
// (a flat sheet mirrors the photographed studio's large softboxes whole: it reflects them at envMapIntensity)
export function rolledSteel(TSL, m, set, axes, { base = [0.6, 0.615, 0.64], rough0 = 0.34, rough1 = 0.6, scale = 2.5, envMapIntensity = 0.45 } = {}) {
  const { attribute, vec2, vec3, mix, texture, dot, clamp, float } = TSL, rest = attribute('rest', 'vec3'), k = 'xyz';
  const uv = vec2(rest[k[axes[0]]], rest[k[axes[1]]]).mul(scale), orm = texture(set.orm, uv), lum = dot(texture(set.map, uv).rgb, vec3(...LUMA));
  m.colorNode = vec3(...base).mul(clamp(mix(float(1), lum.div(0.23), 0.2), 0.8, 1.2));
  m.roughnessNode = mix(float(rough0), float(rough1), clamp(orm.g.mul(2), 0, 1));
  m.envMapIntensity = envMapIntensity;
  return m;
}
export function brushedAluminium(TSL, m, set, paint) {
  const { attribute, vec2, vec3, mix, texture, clamp, float } = TSL, rest = attribute('rest', 'vec3');
  const s = texture(set.orm, vec2(rest.x.add(rest.z).mul(45), rest.y.mul(1.5))).g, s2 = texture(set.orm, vec2(rest.x.sub(rest.z).mul(70), rest.y.mul(2.2).add(0.37))).g;
  const streak = clamp(s.add(s2).mul(1.6), 0, 1);
  m.colorNode = mix(vec3(0.86, 0.88, 0.9).mul(mix(float(0.94), float(1.04), streak)), vec3(0.62, 0.05, 0.07), paint);
  m.metalnessNode = mix(float(1), float(0.35), paint);
  m.roughnessNode = mix(mix(float(0.3), float(0.46), streak), float(0.2), paint);
  if (m.isMeshPhysicalNodeMaterial) { m.clearcoatNode = paint; m.clearcoatRoughnessNode = float(0.1); }
  m.envMapIntensity = 0.32;   // (the studio's softboxes, mirrored whole in the bare necks, would burn out)
  return m;
}
