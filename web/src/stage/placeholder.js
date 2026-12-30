// STAGE's placeholder station, on the same contract as a solver role's module (README, "The contract"): baked, it plays
// tools/stage/placeholder-sim.mjs's run from data/stage/<station>/ at any time, either way; live, it runs the same
// glued-pieces strike (glue.js, Rapier) in the page from the same cut. Both write one row texture of the pieces' transforms
// each frame, which the pieces' material reads.
//
//   const inst = await placeholderStation.create(ctx, params)   ctx/params as in the contract; ctx.rapier: the loaded Rapier
import { pieceMaterial } from './materials.js';
import { createGluedRun } from './glued.js';
import { staticsFor } from './statics.js';

const bin = async (url, T) => new T(await (await fetch(url)).arrayBuffer());

// the cut and the baked run of one station, fetched once and shared by its baked and live instances
const cache = new Map();
export function loadStationData(dataUrl) {
  if (!cache.has(dataUrl)) cache.set(dataUrl, (async () => {
    const r = await fetch(dataUrl + 'meta.json');
    if (!r.ok) throw new Error(`${dataUrl}meta.json: ${r.status}`);
    const meta = await r.json();
    const names = { mesh_pos: Float32Array, mesh_nrm: Int8Array, mesh_piece: Uint16Array, pieces: Float32Array, hull: Float32Array, hull_start: Uint32Array, nbr: Uint16Array, anchored: Uint8Array, xf: Float32Array, ball: Float32Array, dust: Float32Array };
    const arr = await Promise.all(Object.entries(names).map(([k, T]) => bin(dataUrl + k + '.bin', T)));
    const d = Object.fromEntries(Object.keys(names).map((k, i) => [k, arr[i]]));
    return { meta, ...d };
  })());
  return cache.get(dataUrl);
}

export const placeholderStation = {
  ids: ['*'],
  solver: 'Daedala fracture (Voronoi) + Rapier rigid pieces',
  async create(ctx, params = {}) {
    const { THREE, station, lab } = ctx, D = await loadStationData(ctx.dataUrl), meta = D.meta, N = meta.pieces;
    // the pieces' mesh: each corner about its piece's centre, its rest place, its piece
    const geo = new THREE.BufferGeometry(), nv = D.mesh_piece.length;
    const rest = new Float32Array(nv * 3), pf = new Float32Array(nv);
    for (let i = 0; i < nv; i++) { const k = D.mesh_piece[i]; pf[i] = k; for (let c = 0; c < 3; c++) rest[i * 3 + c] = D.pieces[k * 5 + c] + D.mesh_pos[i * 3 + c]; }
    geo.setAttribute('position', new THREE.BufferAttribute(D.mesh_pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(D.mesh_nrm, 4, true));
    geo.setAttribute('rest', new THREE.BufferAttribute(rest, 3));
    geo.setAttribute('piece', new THREE.BufferAttribute(pf, 1));
    const c0 = station.centre;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(c0[0], c0[1], c0[2]), 30);
    const row = new Float32Array(N * 8);
    const tex = new THREE.DataTexture(row, N * 2, 1, THREE.RGBAFormat, THREE.FloatType);
    tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
    const mat = pieceMaterial(THREE, meta.material, tex);
    const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false;
    mesh.castShadow = !meta.material.includes('glass'); mesh.receiveShadow = true;
    mesh.renderOrder = meta.material.includes('glass') || meta.material === 'ice' ? 3 : 0;
    const group = new THREE.Group(); group.name = `placeholder:${station.id}`; group.add(mesh);

    const times = meta.times, F = times.length, xf = D.xf;
    const writeRest = () => { for (let k = 0; k < N; k++) { row.set([D.pieces[k * 5], D.pieces[k * 5 + 1], D.pieces[k * 5 + 2], 0, 0, 0, 0, 1], k * 8); } tex.needsUpdate = true; };
    writeRest();
    const frameAt = t => { if (t <= times[0]) return [0, 0, 0]; if (t >= times[F - 1]) return [F - 1, F - 1, 0]; let a = 0, b = F - 1; while (b - a > 1) { const m = (a + b) >> 1; if (times[m] <= t) a = m; else b = m; } return [a, b, (t - times[a]) / (times[b] - times[a])]; };
    let lastMs = 0;
    const inst = {
      group, station, meta, mode: ctx.mode, solver: meta.solver, duration: meta.duration, fps: meta.fps, ballOut: meta.ballOut, dust: D.dust,
      pose(t) {
        const t0 = performance.now();
        if (t <= 0) { writeRest(); lastMs = performance.now() - t0; return; }
        const [a, b, u] = frameAt(t);
        for (let k = 0; k < N; k++) {
          const oa = (a * N + k) * 7, ob = (b * N + k) * 7, o = k * 8;
          row[o] = xf[oa] + (xf[ob] - xf[oa]) * u; row[o + 1] = xf[oa + 1] + (xf[ob + 1] - xf[oa + 1]) * u; row[o + 2] = xf[oa + 2] + (xf[ob + 2] - xf[oa + 2]) * u;
          let qx = xf[oa + 3], qy = xf[oa + 4], qz = xf[oa + 5], qw = xf[oa + 6], rx = xf[ob + 3], ry = xf[ob + 4], rz = xf[ob + 5], rw = xf[ob + 6];
          if (qx * rx + qy * ry + qz * rz + qw * rw < 0) { rx = -rx; ry = -ry; rz = -rz; rw = -rw; }
          qx += (rx - qx) * u; qy += (ry - qy) * u; qz += (rz - qz) * u; qw += (rw - qw) * u;
          const l = Math.hypot(qx, qy, qz, qw) || 1;
          row[o + 4] = qx / l; row[o + 5] = qy / l; row[o + 6] = qz / l; row[o + 7] = qw / l;
        }
        tex.needsUpdate = true; lastMs = performance.now() - t0;
      },
      // the ball inside the window, from the bake: null before t = 0 and after it left
      ball(t) {
        if (t < 0) return null;
        const out = meta.ballOut;
        if (out && !out.stopped && t > out.t) return null;
        const [a, b, u] = frameAt(t), A = D.ball, oa = a * 6, ob = b * 6;
        return { p: [0, 1, 2].map(c => A[oa + c] + (A[ob + c] - A[oa + c]) * u), v: [3, 4, 5].map(c => A[oa + c] + (A[ob + c] - A[oa + c]) * u) };
      },
      events(t0, t1) { return meta.events.filter(e => e.t >= t0 && e.t < t1); },
      async warm(renderer, camera) { await renderer.compileAsync(group, camera, ctx.scene); },
      stats() { return { ms: lastMs, pieces: N, particles: 0, triangles: meta.triangles }; },
      dispose() { geo.dispose(); mat.dispose(); tex.dispose(); },
      // live: run the strike in the page from the same cut (Rapier), the ball arriving as params.ballIn says
      startLive(R, ballIn, projectile) {
        live?.free();
        const pieces = [];
        for (let k = 0; k < N; k++) pieces.push({ c: [D.pieces[k * 5], D.pieces[k * 5 + 1], D.pieces[k * 5 + 2]], r: D.pieces[k * 5 + 3], volume: D.pieces[k * 5 + 4], hull: D.hull.subarray(D.hull_start[k] * 3, D.hull_start[k + 1] * 3) });
        const nbr = []; for (let i = 0; i < D.nbr.length; i += 2) nbr.push([D.nbr[i], D.nbr[i + 1]]);
        const P = meta;
        live = createGluedRun(R, { lab: projectile ? { ...lab, ball: { ...lab.ball, ...projectile } } : lab, station, pieces, neighbours: nbr, anchored: D.anchored, glue: P.glue, density: P.density, statics: staticsFor(station), ballIn, dt: 5e-5 });
        liveEvents.length = 0; seen = 0;
        return live;
      },
      stepLive(dt, maxSteps = 240) {
        if (!live) return 0;
        const t0 = performance.now(), h = 5e-5; let n = 0;
        const target = live.t + dt;
        while (live.t < target - 1e-9 && n < maxSteps) { live.step(live.firstHit >= 0 && live.t - live.firstHit > 0.06 ? 2.5e-4 : h); n++; }
        for (let k = 0; k < N; k++) { const { p, q } = live.transform(k), o = k * 8; row[o] = p.x; row[o + 1] = p.y; row[o + 2] = p.z; row[o + 4] = q.x; row[o + 5] = q.y; row[o + 6] = q.z; row[o + 7] = q.w; }
        tex.needsUpdate = true;
        // the run's new events since the last call, as the contract has them
        for (; seen < live.events.length; seen++) { const e = live.events[seen]; liveEvents.push(e.kind === 'hit' ? { ...e, material: meta.material, mass: lab.ball.mass } : { t: e.t, kind: 'break', p: e.p, count: 1, size: Math.cbrt(D.pieces[e.piece * 5 + 4]), mass: D.pieces[e.piece * 5 + 4] * meta.density, speed: Math.hypot(...live.ball().v), material: meta.material }); }
        lastMs = performance.now() - t0;
        return n;
      },
      get live() { return live; }, liveEvents: () => liveEvents.splice(0),
      stopLive() { live?.free(); live = null; writeRest(); },
    };
    let live = null, seen = 0; const liveEvents = [];
    return inst;
  },
};
