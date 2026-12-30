// Dust and fine debris from a station's emitters (where pieces were let go, their place, the time, their velocity a moment
// later, their size): puffs of dust where concrete, brick and ceramic break (and frost off ice), and grit for every material
// (glints of glass, splinters of wood, chips of stone), each a closed-form function of the station's time since the ball
// arrived, so they scrub both ways with everything else. A live run adds emitters as it goes (addLive).
//
//   const d = createDust(THREE, scene, { material, emitters: Float32Array (x, y, z, t0, vx, vy, vz, size) })
//   d.time(t)      the station's time (s) to show
import { attribute, uniform, vec3, vec4, float, mix, max, min, exp, step, smoothstep, sqrt, clamp, hash, instanceIndex, uv, dot, pow, mx_noise_vec3, saturate } from 'three/tsl';

const LOOK = {
  'annealed glass': { puff: 0, grit: 700, gritCol: [0.75, 0.85, 0.82], glint: 1, gritSize: [0.0012, 0.005] },
  'tempered glass': { puff: 0, grit: 1600, gritCol: [0.72, 0.84, 0.8], glint: 1, gritSize: [0.0015, 0.006] },
  'laminated glass': { puff: 0, grit: 600, gritCol: [0.7, 0.8, 0.78], glint: 1, gritSize: [0.001, 0.004] },
  ceramic: { puff: 260, puffCol: [0.86, 0.83, 0.77], grit: 600, gritCol: [0.88, 0.86, 0.8], gritSize: [0.0015, 0.006], puffSize: 0.05 },
  wood: { puff: 90, puffCol: [0.62, 0.5, 0.34], grit: 500, gritCol: [0.74, 0.58, 0.36], gritSize: [0.002, 0.009], puffSize: 0.03, splinter: 1 },
  ice: { puff: 220, puffCol: [0.9, 0.95, 1.0], grit: 700, gritCol: [0.85, 0.92, 1.0], glint: 1, gritSize: [0.001, 0.005], puffSize: 0.04 },
  'clay brick': { puff: 700, puffCol: [0.62, 0.36, 0.24], grit: 1500, gritCol: [0.55, 0.28, 0.16], gritSize: [0.0015, 0.008], puffSize: 0.07 },
  concrete: { puff: 900, puffCol: [0.66, 0.65, 0.62], grit: 1800, gritCol: [0.5, 0.49, 0.47], gritSize: [0.0015, 0.008], puffSize: 0.08 },
  'brick wall': { puff: 900, puffCol: [0.62, 0.38, 0.27], grit: 3000, gritCol: [0.55, 0.3, 0.18], gritSize: [0.002, 0.01], puffSize: 0.09 },
  'sheet metal': { puff: 0, grit: 200, gritCol: [0.8, 0.8, 0.82], glint: 1, gritSize: [0.001, 0.003] },
};

export function createDust(THREE, scene, { material, emitters, floorY = 0, maxLive = 256, puffs = true }) {
  const L = LOOK[material] ?? LOOK.concrete, materials = [];
  const uT = uniform(-1);
  // the emitters, the baked ones and room for live ones, as two vec4 attributes picked per particle by index
  const NB = Math.max(1, emitters.length / 8), cap = NB + maxLive;
  const E = new Float32Array(cap * 8); E.set(emitters.subarray(0, NB * 8));
  if (!emitters.length) E.set([0, -50, 0, 1e9, 0, 0, 0, 0.01]);   // nothing to emit: one emitter that never starts
  let nE = Math.max(1, emitters.length / 8);
  const sprites = [], attrs = [];
  const make = (count, build) => {
    if (!count) return;
    const a = new Float32Array(count * 4), b = new Float32Array(count * 4), pick = new Uint32Array(count);
    const A = new THREE.InstancedBufferAttribute(a, 4), B = new THREE.InstancedBufferAttribute(b, 4);
    const fillAll = () => { for (let i = 0; i < count; i++) { const e = Math.min(nE - 1, Math.floor((i * 0.6180339 % 1) * nE)); pick[i] = e; a.set(E.subarray(e * 8, e * 8 + 4), i * 4); b.set(E.subarray(e * 8 + 4, e * 8 + 8), i * 4); } A.needsUpdate = B.needsUpdate = true; };
    fillAll();
    const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false });
    build(m, attribute('emitA', 'vec4'), attribute('emitB', 'vec4'));
    const s = new THREE.Sprite(m); s.count = count; s.frustumCulled = false;
    s.geometry = s.geometry.clone(); s.geometry.setAttribute('emitA', A); s.geometry.setAttribute('emitB', B);
    scene.add(s); sprites.push(s); materials.push(m); attrs.push(fillAll);
  };
  // dust: soft puffs drifting out of the break, slowing in the air, rising a little, spreading and fading
  make(puffs ? L.puff : 0, (m, ea, eb) => {
    const r1 = hash(instanceIndex.add(11)), r2 = hash(instanceIndex.add(97)), r3 = hash(instanceIndex.add(463));
    const age = uT.sub(ea.w).sub(r1.mul(0.01)), a = max(age, 0.0), alive = step(0.0, age);
    const k = float(6.0), v = eb.xyz.mul(0.35).add(vec3(r1.sub(0.5), r2.mul(0.6), r3.sub(0.5)).mul(1.2));
    const travel = v.mul(exp(k.mul(a).negate()).oneMinus().div(k));
    const turb = mx_noise_vec3(ea.xyz.mul(9.0).add(vec3(0, a.mul(0.6), r2.mul(20)))).mul(a.min(2.0).mul(0.05));
    const pp = ea.xyz.add(travel).add(turb).add(vec3(0, a.mul(0.03), 0));
    m.positionNode = vec3(pp.x, max(pp.y, floorY + 0.01), pp.z);
    const size = float(L.puffSize ?? 0.05).mul(mix(0.6, 1.4, r2)).mul(exp(a.mul(-3.0)).oneMinus().mul(2.2).add(0.4));
    m.scaleNode = size.mul(alive);
    const c = uv().sub(0.5).mul(2.0), rr = dot(c, c);
    const life = smoothstep(0.0, 0.02, a).mul(exp(a.mul(-1.1)));
    m.colorNode = vec3(...L.puffCol).mul(mix(0.75, 1.05, r3));
    m.opacityNode = pow(saturate(float(1).sub(rr)), 2.5).mul(life).mul(0.14).mul(alive);
  });
  // grit: small chips on ballistic arcs that bounce once where they land (the floor) and stay there (restitution 0.4,
  // their speed along the floor kept by 0.6: chosen, a chip on concrete, as stage/smokedust.js's grit); glass and ice glint
  make(L.grit, (m, ea, eb) => {
    const r1 = hash(instanceIndex.add(3)), r2 = hash(instanceIndex.add(77)), r3 = hash(instanceIndex.add(1234)), r4 = hash(instanceIndex.add(4242));
    const age = uT.sub(ea.w).sub(r4.mul(0.004));
    const v = eb.xyz.mul(mix(0.35, 1.0, r1)).add(vec3(r1.sub(0.5), r2.sub(0.4), r3.sub(0.5)).mul(1.4));
    const y0 = ea.y.sub(floorY).max(0.01);
    const tLand = v.y.add(sqrt(v.y.mul(v.y).add(y0.mul(19.62)))).div(9.81);
    const t = clamp(age, 0.0, tLand);
    const p1 = ea.xyz.add(vec3(r1.sub(0.5), r2.sub(0.5), r3.sub(0.5)).mul(0.02)).add(v.mul(t)).add(vec3(0, t.mul(t).mul(-4.905), 0));
    // (the bounce: up at 0.4 of the speed it came down at, along the floor at 0.6 of its own, and down again)
    const v1 = vec3(v.x.mul(0.6), v.y.sub(tLand.mul(9.81)).mul(-0.4), v.z.mul(0.6)), t2 = clamp(age.sub(tLand), 0.0, v1.y.mul(2.0 / 9.81));
    const pp = p1.add(v1.mul(t2)).add(vec3(0, t2.mul(t2).mul(-4.905), 0));
    m.positionNode = vec3(pp.x, max(pp.y, floorY + 0.002), pp.z);
    const sz = mix(float(L.gritSize[0]), float(L.gritSize[1]), pow(r4, 3.0));
    m.scaleNode = step(0.0, age).mul(sz).mul(L.splinter ? 1.6 : 1);
    const twinkle = L.glint ? pow(saturate(hash(instanceIndex.add(uT.mul(4000).floor())).sub(0.2)), 3.0).mul(6.0).add(0.6) : float(1);
    m.colorNode = vec3(...L.gritCol).mul(mix(0.3, 0.7, r2)).mul(twinkle);
    const c = uv().sub(0.5).mul(2.0);
    m.opacityNode = step(c.x.abs().add(c.y.abs().mul(mix(0.7, 1.6, r2))), 1.0).mul(step(0.0, age));
    m.rotationNode = r3.mul(6.28);
  });
  return {
    materials, sprites,
    time(t) { uT.value = t; },
    // live runs: emitters as pieces are let go (the oldest are reused past maxLive)
    addLive(list) { for (const e of list) { const i = NB + ((nE - NB) % maxLive + maxLive) % maxLive; E.set(e, Math.min(i, cap - 1) * 8); nE = Math.min(nE + 1, cap); } for (const f of attrs) f(); },
    resetLive() { nE = Math.max(1, emitters.length / 8); for (const f of attrs) f(); },
  };
}
