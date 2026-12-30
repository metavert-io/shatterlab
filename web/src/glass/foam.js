// The bottle's whitewater as a high-speed camera sees it, close up: crisp, each particle of the solver's pool (Daedala's
// liquid-whitewater, Ihmsen et al. 2012, as the bake kept it) drawn as what it stands for at a millimetre's scale:
//   spray (kind 0): a drop, a small water lens, dark in its body, the light in its rim;
//   foam (kind 1): a patch of foam on the water, a lace of bubble walls round clear cells, a glint on each bubble, thinning
//     at its edge and with age as the bubbles burst;
//   bubbles (kind 2): air in the water, a bright ring (light turned at the bubble's wall) round a clear middle.
// Sizes chosen from photographs of splashes and foam (drops 0.5 to 1.1 mm across, foam cells 0.5 to 1.5 mm, bubbles 0.3 to
// 1 mm), each particle its own within them. Blended, its edges smooth at any distance (no dither, no blur).
// foamMesh(THREE, TSL, pool, { cell (m, foam cells' spacing), color }) -> Mesh
export function foamMesh(THREE, TSL, pool, { cell = 0.0007, color = [0.92, 0.94, 0.95] } = {}) {
  const { Fn, If, Discard, float, vec2, vec3, vec4, uv, select, clamp, max, length, sqrt, dot, fwidth, smoothstep, hash, instanceIndex, varying, cameraViewMatrix, cameraProjectionMatrix, mx_worley_noise_vec2, mx_noise_float, viewportSharedTexture, screenUV, pow, abs } = TSL;
  const p = pool.buffers.pos.toAttribute(), v = pool.buffers.vel.toAttribute(), k = pool.buffers.kind.toAttribute();
  const m = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, metalness: 0, roughness: 0.3 });
  const alive = v.w.greaterThan(0), age = clamp(p.w.div(max(v.w, 0.05)), 0, 1);
  const s0 = hash(instanceIndex.add(11)), seed = varying(s0, 'vFoamSeed'), kV = varying(k, 'vFoamKind'), ageV = varying(age, 'vFoamAge');
  // (each its own size within its kind's range: radius, metres)
  const size = select(k.lessThan(0.5), float(0.00025).add(s0.mul(0.0003)), select(k.lessThan(1.5), float(0.0014).add(s0.mul(0.001)).mul(float(1).sub(age.mul(0.55))), float(0.00015).add(s0.mul(0.00035))));
  m.vertexNode = Fn(() => {
    const vc = cameraViewMatrix.mul(vec4(p.xyz, 1)).xyz, q = uv().mul(2).sub(1);
    return select(alive, cameraProjectionMatrix.mul(vec4(vc.add(vec3(q.mul(size), 0)), 1)), vec4(0, 0, -2, 1));
  })();
  const q = uv().mul(2).sub(1), d = length(q), fw = max(fwidth(d), 1e-4);
  const disc = float(1).sub(smoothstep(float(1).sub(fw.mul(1.5)), float(1), d));
  const z = sqrt(max(float(1).sub(dot(q, q)), 0));
  const isSpray = kV.lessThan(0.5), isFoam = kV.greaterThan(0.5).and(kV.lessThan(1.5));
  // foam's lace: the walls between cells (where the nearest two cell centres are about as near: Worley's F1 and F2,
  // squared, whose difference grows linearly away from a wall), a glint at each bubble, the patch's edge ragged
  const R = float(0.0014).add(seed.mul(0.001)), c = q.mul(R.div(cell)).add(vec2(seed.mul(71.3), seed.mul(19.7)));
  const F = mx_worley_noise_vec2(c, 0.9), e = F.y.sub(F.x), fe = max(fwidth(e), 1e-4);
  const wall = float(1).sub(smoothstep(float(0.16).sub(fe), float(0.16).add(fe), e));
  const glint = float(1).sub(smoothstep(float(0.003), float(0.003).add(max(fwidth(F.x), 1e-4).mul(2)), F.x));
  const ragged = float(1).sub(smoothstep(0.55, 0.95, d.add(mx_noise_float(vec3(c.mul(0.7), seed.mul(9))).mul(0.25))));
  const foamA = wall.mul(0.95).add(float(0.16).mul(float(1).sub(wall))).mul(ragged).mul(float(1).sub(ageV.mul(0.6)));
  // a bubble in the water: its rim bright, its middle clear
  const ringA = disc.mul(float(0.1).add(smoothstep(0.55, 0.95, d).mul(0.85)));
  m.opacityNode = Fn(() => {
    const a = select(isSpray, disc, select(isFoam, foamA, ringA)).toVar();
    If(a.lessThan(0.01), () => { Discard(); });
    return a;
  })();
  // shaded as spheres (a drop, a bubble) or a low dome (a foam patch), in view space
  m.normalNode = select(isFoam, vec3(q.mul(0.35), 1).normalize(), vec3(q, z).normalize());
  const col = vec3(...color);
  m.colorNode = select(isSpray, vec3(0.015, 0.018, 0.02), col);
  m.roughnessNode = select(isSpray, float(0.04), select(isFoam, float(0.35), float(0.08)));
  // a drop shows what is behind it, bent and turned over (a small ball lens), dark toward its rim; a bubble's glint and the
  // foam's catch a little of the light behind them too (what a hard key does to thin films of water)
  const lens = viewportSharedTexture(screenUV.sub(q.mul(0.012))).rgb.mul(smoothstep(0.2, 0.8, z).mul(0.75));
  m.emissiveNode = select(isSpray, lens, select(isFoam, col.mul(glint.mul(0.55).add(wall.mul(0.06))), col.mul(pow(abs(d), 6).mul(0.15))));
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m); mesh.count = pool.count; mesh.frustumCulled = false; mesh.name = 'bottle-whitewater';
  return mesh;
}
