// A sheet torn by the ball (a single shot, or the finale's), baked (tools/bonds/bake-tear.mjs): paper, cardboard or woven
// cotton in a frame, its every point in every frame (a copy sits where its point was until it parted) and one index buffer
// of the final triangles, so a tear opens by itself as the frames play. Baked only.
import { TEAR_SOLVER } from './tear-sim.js';
export { TEAR_SOLVER };

import { AMBIENT } from './look.js';
import { trackAt } from '../shared/track.js';
import { tearFringe } from './tear-fringe.js';
const LOOK = { paper: [0xf2f0ea, 0.85], cardboard: [0xb08a5c, 0.95], fabric: [0x3b5a86, 0.98] };

// the sheets' faces, across each sheet from where its points stood: paper's formation (the fibres' cloudy clumping, a few
// millimetres across, a few per cent in its tone); cardboard's kraft liner, mottled, with the flutes under it showing as
// faint bands 6.1 mm apart (B flute; the board's flutes run up the sheet); woven cotton dyed blue, its weave too fine to
// see from the camera but its fuzz a soft sheen at grazing light. Values chosen from photographs
function sheetMaterial(THREE, TSL, material, colour, rough) {
  const { attribute, vec3, float, mix, sin, abs, smoothstep } = TSL, rest = attribute('rest', 'vec3'), c0 = new THREE.Color(colour), c = vec3(c0.r, c0.g, c0.b);
  const physical = material === 'fabric', m = new (physical ? THREE.MeshPhysicalNodeMaterial : THREE.MeshStandardNodeMaterial)({ color: colour, roughness: rough, metalness: 0, side: THREE.DoubleSide });
  const n1 = TSL.mx_noise_float(rest.mul(260)), n2 = TSL.mx_noise_float(rest.mul(900));
  let col;
  if (material === 'cardboard') {
    const flute = sin(rest.z.mul(2 * Math.PI / 0.0061)).mul(0.5).add(0.5);
    col = c.mul(n1.mul(0.06).add(n2.mul(0.03)).add(1)).mul(mix(float(0.97), float(1.03), flute));
  } else if (material === 'fabric') {
    col = c.mul(n1.mul(0.04).add(n2.mul(0.05)).add(1));
    m.sheen = 0.6; m.sheenRoughness = 0.5; m.sheenColor = new THREE.Color(colour).lerp(new THREE.Color(0xffffff), 0.35);
  } else {
    col = c.mul(n1.mul(0.025).add(TSL.mx_noise_float(rest.mul(80)).mul(0.02)).add(1));
  }
  m.colorNode = col; m.emissiveNode = col.mul(AMBIENT);
  return m;
}

export function createTearStation(ctx) {
  const { THREE } = ctx, group = new THREE.Group();
  let meta = null, Q = null, P = null, ballT = null, lastMs = 0, g = null, nrm = null, tris = null, fringe = null;
  const inst = {
    group, duration: 0.06, fps: 1000, ballOut: null,
    pose(t) {
      if (!Q) return;
      const t0 = performance.now(), n = meta.points, u = Math.min(meta.frames - 1, Math.max(0, t * meta.fps)), f = Math.min(meta.frames - 2, Math.floor(u)), a = u - f, o0 = f * n * 3, o1 = (f + 1) * n * 3, { min, max } = meta.box;
      for (let c = 0; c < 3; c++) { const sc = (max[c] - min[c]) / 65534, m0 = min[c] + 32767 * sc; for (let i = c; i < n * 3; i += 3) { const x0 = Q[o0 + i] * sc + m0; P[i] = x0 + (Q[o1 + i] * sc + m0 - x0) * a; } }
      g.attributes.position.needsUpdate = true;
      const N = nrm.array; N.fill(0);
      for (let k = 0; k < tris.length; k += 3) {
        const A = tris[k] * 3, B = tris[k + 1] * 3, C = tris[k + 2] * 3, ux = P[B] - P[A], uy = P[B + 1] - P[A + 1], uz = P[B + 2] - P[A + 2], vx = P[C] - P[A], vy = P[C + 1] - P[A + 1], vz = P[C + 2] - P[A + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        N[A] += nx; N[A + 1] += ny; N[A + 2] += nz; N[B] += nx; N[B + 1] += ny; N[B + 2] += nz; N[C] += nx; N[C + 1] += ny; N[C + 2] += nz;
      }
      for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
      nrm.needsUpdate = true;
      fringe?.update(P);
      lastMs = performance.now() - t0;
    },
    ball(t) {
      if (!ballT) return null;
      if (t < 0) { const b = meta.ballIn; return { p: [b.p[0] + b.v[0] * t, b.p[1] + b.v[1] * t, b.p[2] + b.v[2] * t], v: b.v, r: 0.025 }; }
      return { ...trackAt(ballT, meta.frames, t * meta.fps, 1 / meta.fps), r: 0.025 };   // (between its stored frames: shared/track.js)
    },
    events(t0, t1) { const lo = Math.min(t0, t1), hi = Math.max(t0, t1); return (meta?.events ?? []).filter(e => e.t >= lo && e.t < hi); },
    async warm(renderer, camera) {
      if (!Q) {
        const url = ctx.dataUrl, get = async n => (await fetch(url + n)).arrayBuffer();
        meta = await (await fetch(url + 'meta.json')).json();
        inst.duration = meta.duration; inst.fps = meta.fps; inst.ballOut = meta.ballOut;
        const [q, tr, b] = await Promise.all(['positions', 'tris', 'ball'].map(get));
        Q = new Int16Array(q); tris = new Uint32Array(tr); ballT = new Float32Array(b); P = new Float32Array(meta.points * 3);
        g = new THREE.BufferGeometry();
        const pos = new THREE.BufferAttribute(P, 3); pos.setUsage(THREE.DynamicDrawUsage); nrm = new THREE.BufferAttribute(new Float32Array(meta.points * 3), 3); nrm.setUsage(THREE.DynamicDrawUsage);
        g.setAttribute('position', pos); g.setAttribute('normal', nrm); g.setIndex(new THREE.BufferAttribute(tris, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 10);
        const [colour, rough] = LOOK[meta.material] ?? LOOK.paper;
        // (where each point stood: the first frame, for the sheet's grain and the torn edges' strips)
        const P0 = new Float32Array(meta.points * 3), { min, max } = meta.box;
        for (let c = 0; c < 3; c++) { const sc = (max[c] - min[c]) / 65534, m0 = min[c] + 32767 * sc; for (let i = c; i < meta.points * 3; i += 3) P0[i] = Q[i] * sc + m0; }
        g.setAttribute('rest', new THREE.BufferAttribute(P0, 3));
        const mt = sheetMaterial(THREE, ctx.TSL, meta.material, colour, rough);
        const m = new THREE.Mesh(g, mt);
        m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; group.add(m);
        fringe = tearFringe(THREE, ctx.TSL, meta, tris, P0, meta.material, colour); group.add(fringe.mesh);
        inst.pose(0);
      }
      await renderer.compileAsync(group, camera, ctx.scene);
    },
    stats() { return { ms: lastMs, pieces: 1, particles: 0, triangles: (tris ? tris.length / 3 : 0) + (fringe ? fringe.edges * 2 : 0) }; },
    dispose() { g?.dispose(); fringe?.dispose(); group.traverse(o => o.material?.dispose?.()); },
  };
  return inst;
}
