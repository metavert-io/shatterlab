// The sheet metal station (README "The contract"): baked (pose(t) from tools/bonds/bake-sheet.mjs: positions quantised per
// frame, one index buffer of the final triangles) or live (step(dt): the shell solver in the page on a 30 mm mesh, the ball
// trading momentum with the triangles it touches).
import { createSheetSim, SHEET_SOLVER } from './sheet-build.js';
import { metal, warmStudio } from './look.js';
import { bondsTextures, rolledSteel } from './textures.js';
import { trackAt } from '../shared/track.js';
export { SHEET_SOLVER };

function sheetMesh(THREE, cap, tris, steel = false, TSL = null, T = {}, axes = [2, 1]) {
  const g = new THREE.BufferGeometry(), pos = new THREE.BufferAttribute(new Float32Array(cap * 3), 3), nrm = new THREE.BufferAttribute(new Float32Array(cap * 3), 3);
  pos.setUsage(THREE.DynamicDrawUsage); nrm.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position', pos); g.setAttribute('normal', nrm);
  const index = new THREE.BufferAttribute(new Uint32Array(Math.max(tris.length, 3)), 1); index.array.set(tris); g.setIndex(index);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e3);
  const mat = steel ? metal(THREE, { color: 0x9aa0a7, roughness: 0.42, metalness: 0.85 }) : metal(THREE, { color: 0xd6dade, roughness: 0.32 });
  // the photographed finish (textures.js) across the sheet's plane at rest: cold-rolled steel, or the aluminium sheet's
  // own mill finish (lighter, smoother); each point's rest is its first place (a point a tear adds, where it was made)
  if (T.steel && TSL) rolledSteel(TSL, mat, T.steel, axes, steel ? { scale: 4 } : { base: [0.8, 0.82, 0.84], rough0: 0.26, rough1: 0.46, scale: 4 });
  const rest = new THREE.BufferAttribute(new Float32Array(cap * 3), 3); g.setAttribute('rest', rest); let restN = 0;
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true;
  const set = (P, n, newTris) => {
    pos.array.set(P.subarray ? P.subarray(0, n * 3) : P.slice(0, n * 3)); pos.needsUpdate = true;
    if (n > restN) { for (let i = restN * 3; i < n * 3; i++) rest.array[i] = pos.array[i]; restN = n; rest.needsUpdate = true; }
    if (newTris) { if (newTris.length > index.array.length) { const a = new THREE.BufferAttribute(new Uint32Array(newTris.length * 2), 1); g.setIndex(a); } g.index.array.set(newTris); g.index.needsUpdate = true; g.setDrawRange(0, newTris.length); }
    const N = nrm.array, T = g.index.array, A = pos.array, m = g.drawRange.count === Infinity ? tris.length : g.drawRange.count; N.fill(0, 0, n * 3);
    for (let k = 0; k < m; k += 3) {
      const a = T[k] * 3, b = T[k + 1] * 3, c = T[k + 2] * 3, ux = A[b] - A[a], uy = A[b + 1] - A[a + 1], uz = A[b + 2] - A[a + 2], vx = A[c] - A[a], vy = A[c + 1] - A[a + 1], vz = A[c + 2] - A[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      N[a] += nx; N[a + 1] += ny; N[a + 2] += nz; N[b] += nx; N[b + 1] += ny; N[b + 2] += nz; N[c] += nx; N[c + 1] += ny; N[c + 2] += nz;
    }
    for (let i = 0; i < n * 3; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
    nrm.needsUpdate = true;
  };
  return { mesh, set, dispose() { g.dispose(); mat.dispose(); } };
}

export function createSheetStation(ctx, params = {}) {
  const { THREE, station: st, lab } = ctx, live = ctx.mode === 'live', group = new THREE.Group();
  // (the page's clock goes by the time a live step took, less than it asked for at rates the page cannot keep)
  let meta = null, Q = null, ballT = null, view = null, sim = null, lastMs = 0, P = null, events = [], torn = 0, acc = 0, t = 0, hit = false, v0 = [0, 0, 0];
  const inst = {
    group, duration: 0.05, fps: 10000, ballOut: null,
    pose(tt) {
      if (!Q) return;
      const t0 = performance.now(), T = meta.times, n = meta.points;
      let k = 0; while (k + 1 < T.length && T[k + 1] <= tt) k++;
      const k1 = Math.min(T.length - 1, k + 1), a = k1 > k ? Math.min(1, Math.max(0, (tt - T[k]) / (T[k1] - T[k]))) : 0;
      const { min, max } = meta.box, o0 = k * n * 3, o1 = k1 * n * 3;
      for (let c = 0; c < 3; c++) { const sc = (max[c] - min[c]) / 65534, m0 = min[c] + 32767 * sc; for (let i = c; i < n * 3; i += 3) { const x0 = Q[o0 + i] * sc + m0; P[i] = x0 + (Q[o1 + i] * sc + m0 - x0) * a; } }
      view.set(P, n, null);
      lastMs = performance.now() - t0;
    },
    step(dt) {
      if (!sim) return;
      const t0 = performance.now(), s = sim.shell, h = s.stableDt(), from = t;
      acc = Math.min(acc, h) + dt;
      while (acc > h && performance.now() - t0 < 6) { const d = Math.min(acc, h * 8); s.step(d); acc -= d; t += d; }
      const Bv = s.spheres[0].velocity;
      if (!hit && Math.hypot(Bv[0] - v0[0], Bv[1] - v0[1], Bv[2] - v0[2]) > 0.3) { hit = true; events.push({ t: (from + t) / 2, simT: t, kind: 'hit', p: [...s.spheres[0].center], speed: Math.hypot(...v0), energy: 0.5 * lab.ball.mass * (v0[0] ** 2 + v0[1] ** 2 + v0[2] ** 2), mass: lab.ball.mass, size: lab.ball.diameter, material: 'aluminium' }); }
      if (!hit) v0 = [Bv[0], Bv[1], Bv[2]];
      if (s.torn > torn) { events.push({ t: (from + t) / 2, simT: t, kind: 'tear', p: [...s.spheres[0].center], speed: Math.hypot(...s.spheres[0].velocity), energy: 0, mass: 0, size: 0, count: s.torn - torn, material: 'aluminium' }); view.set(s.P, s.count(), s.tris()); torn = s.torn; }
      else view.set(s.P, s.count(), null);
      const B = s.spheres[0];
      if (!inst.ballOut && B.center[0] > st.window.exit) inst.ballOut = { t, p: [...B.center], v: [...B.velocity] };
      lastMs = performance.now() - t0;
      return t - from;
    },
    ball(tt) {
      if (live) return sim ? { p: [...sim.shell.spheres[0].center], v: [...sim.shell.spheres[0].velocity], r: lab.ball.diameter / 2 } : null;
      if (!ballT) return null;
      const T = meta.times; let k = 0; while (k + 1 < T.length && T[k + 1] <= tt) k++;
      if (tt < T[0]) { const b = meta.ballIn; return { p: [b.p[0] + b.v[0] * tt, b.p[1] + b.v[1] * tt - 4.905 * tt * tt, b.p[2] + b.v[2] * tt], v: [b.v[0], b.v[1] - 9.81 * tt, b.v[2]], r: lab.ball.diameter / 2 }; }
      if (meta.ballOut && !meta.ballOut.stopped && tt > meta.ballOut.t) return null;
      // (between its stored frames: shared/track.js)
      const h = k + 1 < T.length ? T[k + 1] - T[k] : 0, x = k + (h > 0 ? Math.min(1, (tt - T[k]) / h) : 0);
      return { ...trackAt(ballT, T.length, x, h), r: lab.ball.diameter / 2 };
    },
    events(t0, t1) { const lo = Math.min(t0, t1), hi = Math.max(t0, t1); return (live ? events : meta?.events ?? []).filter(e => e.t >= lo && e.t < hi); },
    async warm(renderer, camera) {
      if (live && !sim) {
        const b = params.ballIn ?? { p: [st.window.entry, st.impact[1], st.impact[2]], v: [23.5, 0, 0] };
        sim = createSheetSim(st, { ballIn: b, ball: lab.ball, edge: 0.03, material: /steel/i.test(params.material ?? '') ? 'steel' : 'aluminium' }); v0 = [...sim.shell.spheres[0].velocity];
        const T = await bondsTextures(THREE);
        view = sheetMesh(THREE, sim.shell.P.length / 3, sim.shell.tris(), /steel/i.test(params.material ?? ''), ctx.TSL, T); group.add(view.mesh);
        ctx.probes?.apply(view.mesh.material, st.set ? { at: st.centre } : {});   // (the lab reflected: STAGE's probes)
        view.set(sim.shell.P, sim.shell.count(), null);
      } else if (!live && !Q) {
        const url = ctx.dataUrl, get = async n => (await fetch(url + n)).arrayBuffer();
        meta = await (await fetch(url + 'meta.json')).json();
        inst.duration = meta.duration; inst.ballOut = meta.ballOut;
        const [q, tr, b] = await Promise.all(['positions', 'tris', 'ball'].map(get));
        Q = new Int16Array(q); ballT = new Float32Array(b); P = new Float32Array(meta.points * 3);
        const T = await bondsTextures(THREE), ext = [0, 1, 2].map(c => meta.box.max[c] - meta.box.min[c]), axes = [0, 1, 2].sort((a, b) => ext[b] - ext[a]).slice(0, 2);
        view = sheetMesh(THREE, meta.points, new Uint32Array(tr), /DC04|steel/i.test(meta.material ?? ''), ctx.TSL, T, axes); group.add(view.mesh);
        ctx.probes?.apply(view.mesh.material, st.set ? { at: st.centre } : {});   // (the lab reflected: STAGE's probes)
        inst.pose(0);
      }
      await warmStudio(THREE, renderer, ctx.scene);
      await renderer.compileAsync(group, camera, ctx.scene);
    },
    stats() { return { ms: lastMs, pieces: 1, particles: 0, triangles: live ? (sim?.shell.triCount() ?? 0) : (meta?.triangles ?? 0) }; },
    dispose() { view?.dispose(); },
  };
  return inst;
}
