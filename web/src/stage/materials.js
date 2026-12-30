// The pieces' look by material, for STAGE's placeholders (a solver role's module brings its own). Every piece is drawn by
// one mesh per target: its corners carry the piece's index and are moved in the vertex shader by that piece's transform
// (a row texture the page writes each frame: position, then rotation, two texels a piece). The normal's w says whether a
// face is a fresh cut (inside) or the target's own surface, and each material shades the two apart: a glaze over biscuit,
// planed pine over torn fibres, a float-glass face over a green-edged break, a fired skin over grit.
//
//   const m = pieceMaterial(THREE, material, rowTexture)
import {
  Fn, attribute, textureLoad, ivec2, int, vec3, vec4, float, mix, smoothstep, abs, fract, sin, normalize, cross, dot, saturate,
  positionLocal, mx_noise_float, mx_fractal_noise_float, varying, transformNormalToView, bumpMap, select, pow, cameraPosition, positionWorld, max,
} from 'three/tsl';

const qrot = (q, v) => v.add(cross(q.xyz, cross(q.xyz, v).add(v.mul(q.w))).mul(2));

export function pieceMaterial(THREE, material, rowTex) {
  const piece = int(attribute('piece', 'float').add(0.5));
  const P = textureLoad(rowTex, ivec2(piece.mul(2), 0)), Q = textureLoad(rowTex, ivec2(piece.mul(2).add(1), 0));
  const aN = attribute('normal', 'vec4');
  // (the geometry's own position: positionLocal becomes the moved one once positionNode is set)
  const local = attribute('position', 'vec3');
  const world = qrot(Q, local).add(P.xyz);
  // where this point sat in the intact target (for textures that run on through the cuts): its rest place = centre + local
  const rest = varying(attribute('rest', 'vec3'), 'vRest');
  // a cut face shows only once its piece has moved (an intact target shows its own surface; the cuts inside it are not
  // there yet): how far the piece is from where it sat, and how far it has turned
  const centre0 = attribute('rest', 'vec3').sub(local);
  const moved = saturate(P.xyz.sub(centre0).length().mul(400.0).add(float(1).sub(abs(Q.w)).mul(800.0)));
  const inside = varying(aN.w.mul(moved), 'vInside'), cutFace = varying(aN.w, 'vCutFace');
  const nW = varying(qrot(Q, aN.xyz), 'vNW');
  const kind = material;
  const glassy = kind.includes('glass') || kind === 'ice';
  const m = glassy
    ? new THREE.MeshPhysicalNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, metalness: 0, roughness: 0.04, clearcoat: 0, ior: 1.52 })
    : new THREE.MeshStandardNodeMaterial({ metalness: kind === 'sheet metal' ? 1 : 0 });
  m.positionNode = world;
  const baseN = transformNormalToView(normalize(nW));
  m.normalNode = baseN;
  const p = rest;
  if (kind.includes('glass')) {
    // float glass: clear faces, the broken edges green (iron in soda-lime), bright where they catch the light
    const edge = saturate(inside);
    const view = normalize(cameraPosition.sub(positionWorld)), facing = abs(dot(view, normalize(nW)));
    const fres = pow(float(1).sub(facing), 3);
    const tint = kind.includes('laminated') ? vec3(0.78, 0.86, 0.84) : vec3(0.84, 0.92, 0.9);
    m.colorNode = mix(tint.mul(0.08), vec3(0.18, 0.42, 0.34), edge);
    // (a cut face of a piece that has not moved is not there yet: nothing of it shows, its reflections neither)
    m.opacityNode = select(cutFace.greaterThan(0.5), edge.mul(0.85), float(0.1).add(fres.mul(0.55)));
    m.roughnessNode = mix(float(0.02), float(0.18), edge);
    m.emissiveNode = vec3(0.2, 0.45, 0.38).mul(edge.mul(0.06));
  } else if (kind === 'ice') {
    const bub = smoothstep(0.62, 0.75, mx_noise_float(p.mul(70.0)).mul(0.5).add(0.5));
    const cloud = mx_fractal_noise_float(p.mul(9.0), 3, 2.0, 0.5).mul(0.5).add(0.5);
    m.colorNode = mix(vec3(0.55, 0.72, 0.85).mul(0.25), vec3(0.85, 0.92, 0.98), saturate(inside.mul(0.6).add(bub.mul(0.5)).add(cloud.mul(0.15))));
    m.opacityNode = select(cutFace.greaterThan(0.5), inside.mul(0.75), mix(float(0.22), float(0.6), bub));
    m.roughnessNode = mix(float(0.03), float(0.35), inside);
  } else if (kind === 'ceramic') {
    // a white stoneware glaze with a blue band near the rim; broken: dull buff biscuit
    const r = p.yz.sub(vec3(0).yz);
    const glaze = vec3(0.55, 0.545, 0.52);
    const bis = vec3(0.78, 0.72, 0.62).mul(mx_noise_float(p.mul(300.0)).mul(0.08).add(0.95));
    m.colorNode = mix(glaze, bis, inside);
    m.roughnessNode = mix(float(0.22), float(0.85), inside);
    void r;
  } else if (kind === 'wood') {
    // pine: growth rings across the grain (the grain along the board's length), knots of none; cut: pale torn fibre
    const ring = fract(mx_noise_float(p.mul(vec3(2.0, 0.15, 2.0))).mul(3.0).add(abs(p.x.mul(41.0)).add(abs(p.z.mul(37.0)))));
    const late = smoothstep(0.65, 0.9, ring);
    const plank = mix(vec3(0.72, 0.52, 0.3), vec3(0.5, 0.31, 0.15), late);
    const fibre = mx_noise_float(p.mul(vec3(260.0, 6.0, 260.0))).mul(0.5).add(0.5);
    const torn = mix(vec3(0.86, 0.72, 0.5), vec3(0.7, 0.55, 0.35), fibre);
    m.colorNode = mix(plank, torn, inside);
    m.roughnessNode = mix(float(0.6), float(0.92), inside);
  } else if (kind === 'clay brick' || kind === 'brick wall') {
    const g = mx_fractal_noise_float(p.mul(40.0), 3, 2.0, 0.5).mul(0.5).add(0.5);
    const fire = mx_noise_float(p.mul(6.0)).mul(0.5).add(0.5);
    m.colorNode = mix(mix(vec3(0.42, 0.14, 0.07), vec3(0.6, 0.24, 0.12), fire), vec3(0.72, 0.38, 0.22).mul(g.mul(0.3).add(0.8)), inside);
    m.roughnessNode = float(0.92);
  } else if (kind === 'concrete') {
    const agg = smoothstep(0.55, 0.7, mx_noise_float(p.mul(55.0)).mul(0.5).add(0.5));
    const paste = mx_fractal_noise_float(p.mul(20.0), 3, 2.0, 0.5).mul(0.5).add(0.5);
    const skin = vec3(0.52, 0.51, 0.49).mul(paste.mul(0.15).add(0.9));
    const brokenC = mix(vec3(0.6, 0.58, 0.55), vec3(0.38, 0.36, 0.33), agg).mul(paste.mul(0.2).add(0.85));
    m.colorNode = mix(skin, brokenC, inside);
    m.roughnessNode = float(0.95);
  } else if (kind === 'sheet metal') {
    m.colorNode = vec3(0.86, 0.87, 0.88);
    m.roughnessNode = mix(float(0.28), float(0.5), inside).add(mx_noise_float(p.mul(vec3(400.0, 4.0, 4.0))).mul(0.05));
  } else {
    m.colorNode = vec3(0.6);
  }
  return m;
}
