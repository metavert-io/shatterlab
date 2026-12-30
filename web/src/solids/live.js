// SOLIDS live: the station's target as an MPM solid on the page's GPU (daedala/solvers/mpm-solid) at a coarser cell than
// the bake (spec.liveDx), struck by the page's ball. The mesh follows the particles on the GPU (daedala/nodes/fragments'
// skin), its pieces are re-cut from the damage a few times a millisecond in a worker (daedala/solvers/mpm-fragments), and
// once they have flown apart (spec.tMPM after contact) they go to rigid bodies (Rapier) to fall and settle.
// step(dt) returns the time it took, less than dt where the solver needs longer: it runs at most liveSubs substeps a frame,
// fewer when the page's frames come slower, and the page's clock (and its readout) goes at the rate that gives.
import { createSolidMPM, fillSolid, weibullField, grainField, hertzTime, ROW } from 'daedala/solvers/mpm-solid';
import { SOLIDS } from 'daedala/solvers/mpm-solid-materials';
import { fragments, skinVertices, vertexNormals, pieceMotion } from 'daedala/solvers/mpm-fragments';
import { fragmentGeometry, fragmentMaterial } from 'daedala/nodes/fragments';
import { instancedArray, uniform } from 'three/tsl';
import { TARGETS } from './targets.js';
import { solidMaps } from './looks.js';

const R4 = ROW * 4, MAX_PIECES = 2048, CRUMBLE = 0.012, APART = 2.5;   // (s of the run; how far crushed grains part before they are dust, times their spacing: chosen)
// (Rapier in 100 units to the metre: its contacts between shapes of a few hundredths of a unit go wrong, tools/solids/lib.mjs)
const RS = 100;

let RP = null;
const rapier = async () => { if (!RP) { const m = await import('@dimforge/rapier3d-simd-compat'); RP = m.default ?? m; await RP.init(); } return RP; };

export function createLive(ctx, params, id) {
  const { THREE, renderer, station: st, lab } = ctx, C = st.centre;
  // (live: a coarser cell, about four particles a cell instead of eight (spacing dx / 1.6), a CFL of 0.45 instead of 0.3 and a
  // tighter domain: about a third of the bake's work per simulated microsecond)
  const spec = { ...TARGETS[id](), ...(params.spec ?? {}) }, mat = SOLIDS[spec.material], dx = spec.liveDx ?? spec.dx * 2, sp = dx / (spec.livePpcAxis ?? 1.6), CFL = spec.liveCfl ?? 0.45;
  const R = (params.projectile?.diameter ?? lab.ball.diameter) / 2, MB = params.projectile?.mass ?? lab.ball.mass, g = lab.air.g;
  const ballIn = params.ballIn ?? { t: 0, p: [st.window.entry, st.impact[1], st.impact[2]], v: [st.nominal.speedIn, 0, 0] };
  const group = new THREE.Group(); group.position.set(...C);
  let solver = null, f = null, mesh = null, material = null, restBuf = null, grain = null, worker = null, cutting = false, loose = null, maps = null, flying = null;
  let t = 0, started = false, tContact = Infinity, handed = false, holding = false, rigid = null, lastMs = 0, lastSubs = 0, pace = 0.5, lastStep = 0, lastCols = null, pieces = 1, reading = false;
  const events = [];
  let ballState = { p: [...ballIn.p], v: [...ballIn.v] };
  // the look laid as the recorded target's is: by each place's rest position in the lab, with its photographed materials; the
  // glaze's band by the depth under the plate's skin, and the ice's crushed zone round the hit (index.js)
  const crushOn = uniform(0), depth = id === 'plate';
  const lookOf = o => fragmentMaterial(THREE, mat.look, { grainAxis: spec.grainAxis ?? [1, 0, 0], maps: maps ?? undefined, origin: C, depth, crush: id === 'ice' ? { at: [C[0] + spec.box.min[0], st.impact[1], st.impact[2]], radius: 1.2 * R, show: crushOn } : undefined, ...o });
  const geometryOf = m => fragmentGeometry(depth ? { ...m, depth: Float32Array.from({ length: m.position.length / 3 }, (_, v) => -spec.sdf(m.position[v * 3], m.position[v * 3 + 1], m.position[v * 3 + 2])) } : m, THREE);
  // the pieces in flight: each vertex where the hand-off left it on its piece, the pieces' places in xf (fragments' pose)
  const xf = instancedArray(MAX_PIECES * 2, 'vec4');
  const front = C[0] + spec.box.min[0] - R - 0.25 * dx;
  const free = (b, dt) => ({ p: b.p.map((x, c) => x + b.v[c] * dt + (c === 1 ? -0.5 * g * dt * dt : 0)), v: b.v.map((x, c) => x + (c === 1 ? -g * dt : 0)) });

  function build() {
    f = fillSolid({ min: spec.box.min, max: spec.box.max, spacing: sp, inside: spec.inside, mat: 0, jitter: 0.3, seed: 1 });
    const n = f.mat.length;
    grain = spec.grain ? grainField(f.pos, spec.grain) : null;
    const mg = 0.02, reach = 0.07;
    const lo = [spec.box.min[0] - 2 * R - mg, spec.box.min[1] - mg, spec.box.min[2] - mg], hi = [spec.box.max[0] + reach, spec.box.max[1] + mg, spec.box.max[2] + mg];
    const origin = lo.map(v => v - 3 * dx), gridN = lo.map((v, c) => Math.ceil((hi[c] - v) / dx) + 7);
    solver = createSolidMPM(renderer, { particles: n, grid: gridN, dx, origin, spacing: sp, materials: [spec.material], gravity: g });
    solver.setParticles({ pos: f.pos, mat: f.mat, grain: grain?.grain, strength: weibullField(f.pos, mat.weibull ?? 0, mat.grain ?? 0, 10) });
    solver.setColliders(colliders([0, -10, 0], [0, 0, 0]));
    // the particles' rest positions for the GPU skin
    restBuf = instancedArray(n, 'vec4');
    for (let i = 0; i < n; i++) restBuf.value.array.set([f.pos[i * 3], f.pos[i * 3 + 1], f.pos[i * 3 + 2], 1], i * 4);
    restBuf.value.needsUpdate = true;
    const whole = fragments({ rest: f.pos, lattice: f.lattice, damage: new Float32Array(n), sdf: spec.sdf, minCells: 1 });
    material = lookOf({ skin: { S: solver.S, rest: restBuf, row: ROW } });
    setMesh(whole.mesh);
    // (what the pieces fly as, made and compiled before the shot, out of sight)
    flying = new THREE.Mesh(flightGeometry(whole.mesh, whole.mesh.position, whole.mesh.normal), lookOf({ pose: { xf, residualScale: uniform(1), normals: true } }));
    flying.castShadow = true; flying.receiveShadow = true; flying.frustumCulled = false; flying.visible = false; group.add(flying);
    // (what is polished reflects the lab, as the recorded one does)
    if (id === 'plate' || id === 'ice') for (const m of [material, flying.material]) ctx.probes?.apply(m);
  }
  // (x: where the vertices are, n: their normals there; both in the target's frame)
  function flightGeometry(m, x, n) {
    const geo = geometryOf({ position: m.position, normal: m.normal, crack: m.crack, piece: m.piece, index: m.index });
    geo.setAttribute('residual', new THREE.BufferAttribute(Float32Array.from(x, (v, i) => v - m.position[i]), 3));
    geo.setAttribute('bentNormal', new THREE.BufferAttribute(Float32Array.from(n), 3));
    return geo;
  }
  function setMesh(m) {
    const geo = geometryOf(m);
    if (mesh) { mesh.geometry.dispose(); mesh.geometry = geo; } else { mesh = new THREE.Mesh(geo, material); mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false; group.add(mesh); }
  }
  const colliders = (pB, vB) => [
    { kind: 'capsule', p0: pB, radius: R, velocity: vB, mass: MB, friction: 0.15, compliance: mat.kind === 'brittle' || spec.material === 'ice' ? hertzTime({ m: MB, R, E1: lab.ball.E, nu1: lab.ball.nu, E2: mat.E, nu2: mat.nu, v: Math.max(1, Math.hypot(...vB)) }) / 4 : 0 },
    ...(spec.supports ?? []).map(s => ({ kind: 'box', centre: s.centre, halfExtents: s.half, friction: 0.5 })),
    ...(spec.held ?? []).map(s => ({ kind: 'box', centre: s.centre, halfExtents: s.half, sticky: true })),
  ];
  // re-cut the pieces from the damage, off the main thread
  async function recut() {
    cutting = true;
    const buf = await solver.read(), n = f.mat.length;
    const dmg = new Float32Array(n), cur = new Float32Array(n * 3), gone = new Uint8Array(n), fib = mat.kind === 'wood' ? new Float32Array(n) : null;
    for (let i = 0; i < n; i++) { const b = i * R4; dmg[i] = buf[b + 7]; cur[i * 3] = buf[b]; cur[i * 3 + 1] = buf[b + 1]; cur[i * 3 + 2] = buf[b + 2]; gone[i] = buf[b + 3] > 99.5 || buf[b + 3] < 0 ? 1 : 0; if (fib) fib[i] = buf[b + 38]; }
    let res;
    if (typeof Worker === 'undefined') {
      // (no workers, as in Node's checks: on this thread)
      const F = fragments({ rest: f.pos, lattice: f.lattice, damage: dmg, current: cur, gone, fibre: fib ?? undefined, grain: grain?.grain, sdf: spec.sdf, minCells: 6, dustPieces: true, apart: APART, loose: loose ?? undefined });
      res = { loose: F.loose, solid: F.solidCount, pieces: F.pieces.map(p => p.particles), mesh: F.mesh };
    } else {
      worker ??= new Worker(new URL('./live-worker.js', import.meta.url), { type: 'module' });
      res = await new Promise(resolve => { worker.onmessage = e => resolve(e.data); worker.postMessage({ id, rest: f.pos, lattice: f.lattice, damage: dmg, current: cur, gone, fibre: fib, grain: grain?.grain ?? null, apart: APART, loose }); });
    }
    params.onCut?.(res, buf, { rest: f.pos, t: t - tContact });   // (for the checks)
    loose = res.loose;
    if (res.mesh) {
      if (res.solid > pieces) events.push({ t, kind: res.solid > 8 ? 'shatter' : 'crack', p: C, speed: 0, energy: 0, count: res.solid, material: spec.material });
      pieces = res.solid; setMesh(res.mesh);
    }
    cutting = false;
    return res;
  }
  let stepsSinceCut = 0, cutThisStep = false;
  // The hand-off: the pieces cut once more while the solid goes on moving, then each flies as a rigid body with the velocity
  // and spin of its particles, falling onto the floor and the station's supports as the hull of its own points; a piece in
  // a clamp stays there. The pieces do not collide with each other: their hulls overlap where they parted.
  async function handoff() {
    handed = true;
    const [res, RP] = await Promise.all([recut(), rapier()]);
    holding = true;
    const buf = await solver.read(), M = { ...res.mesh, index: res.pieces.length > MAX_PIECES ? res.mesh.index.filter((_, i, a) => res.mesh.piece[a[i - i % 3]] < MAX_PIECES) : res.mesh.index }, X = skinVertices({ ...M, rest: f.pos }, buf), V = X.length / 3, P = Math.min(MAX_PIECES, res.pieces.length), solidP = Math.min(P, res.solid);
    const motion = res.pieces.slice(0, P).map(p => pieceMotion(p, buf, solver));
    // (the normals the skin had: the rest ones and what the bending added)
    const n0 = vertexNormals(M.position, M.index), n1 = vertexNormals(X, M.index), nrm = new Float32Array(V * 3);
    for (let v = 0; v < V * 3; v += 3) { const a = [0, 1, 2].map(e => M.normal[v + e] + n1[v + e] - n0[v + e]), l = Math.hypot(...a) || 1; for (let e = 0; e < 3; e++) nrm[v + e] = a[e] / l; }
    flying.geometry.dispose(); flying.geometry = flightGeometry(M, X, nrm);
    // each piece's points farthest out in 62 directions: its hull, near enough to fall and settle on
    const dirs = []; for (let a = -2; a <= 2; a++) for (let q = -2; q <= 2; q++) for (let c = -2; c <= 2; c++) if (Math.max(Math.abs(a), Math.abs(q), Math.abs(c)) === 2 && (a + q + c) % 2 === 0) { const l = Math.hypot(a, q, c); dirs.push([a / l, q / l, c / l]); }
    const D = dirs.length, best = new Float32Array(P * D).fill(-Infinity), at = new Int32Array(P * D).fill(-1), gripped = new Uint8Array(P);
    const near = { d: Infinity, k: -1 }, bp = ballState.p.map((x, c) => x - C[c]);
    for (let v = 0; v < V; v++) {
      const p = M.piece[v]; if (p >= P) continue; const x = X[v * 3], y = X[v * 3 + 1], z = X[v * 3 + 2];
      for (let d = 0; d < D; d++) { const h = x * dirs[d][0] + y * dirs[d][1] + z * dirs[d][2]; if (h > best[p * D + d]) { best[p * D + d] = h; at[p * D + d] = v; } }
      for (const s of spec.held ?? []) if (Math.abs(x - s.centre[0]) <= s.half[0] && Math.abs(y - s.centre[1]) <= s.half[1] && Math.abs(z - s.centre[2]) <= s.half[2]) gripped[p] = 1;
      const d = Math.hypot(x - bp[0], y - bp[1], z - bp[2]); if (d < near.d) { near.d = d; near.k = p; }
    }
    const world = new RP.World({ x: 0, y: -g * RS, z: 0 }); world.lengthUnit = RS;
    const box = (c, h) => world.createCollider(RP.ColliderDesc.cuboid(...h.map(x => x * RS)).setTranslation(...c.map(x => x * RS)).setFriction(0.6).setCollisionGroups(0x0001ffff));
    box([0, -C[1] - 0.5, 0], [50, 0.5, 50]); for (const s of [...(spec.supports ?? []), ...(spec.held ?? [])]) box(s.centre, s.half);
    const bodies = motion.map((m, k) => {
      if (!m) return null;
      const body = world.createRigidBody((gripped[k] ? RP.RigidBodyDesc.fixed() : RP.RigidBodyDesc.dynamic()).setTranslation(...m.com.map(x => x * RS)).setLinvel(...m.velocity.map(x => x * RS)).setAngvel({ x: m.angular[0], y: m.angular[1], z: m.angular[2] }).setAngularDamping(0.2).setCcdEnabled(true));
      const pts = [...new Set(at.subarray(k * D, k * D + D))].filter(v => v >= 0), L = new Float32Array(pts.length * 3);
      pts.forEach((v, q) => { for (let e = 0; e < 3; e++) L[q * 3 + e] = (X[v * 3 + e] - m.com[e]) * RS; });
      const r = Math.cbrt(m.mass / mat.rho * 3 / (4 * Math.PI)) * RS;
      const shape = (pts.length > 4 ? RP.ColliderDesc.convexHull(L) : null) ?? RP.ColliderDesc.ball(r);
      if (!gripped[k]) world.createCollider(shape.setMass(m.mass).setFriction(0.6).setRestitution(0.15).setCollisionGroups(0x00020001), body);
      return body;
    });
    // the ball: against the pieces it has not gone into (its centre half its radius off their hulls);
    // held where it is buried and slow against the piece round it, or has that piece's material still ahead of it (the two
    // then go on together); else on its way through the hole it made
    world.propagateModifiedBodyPositionsToColliders();
    const bpS = { x: bp[0] * RS, y: bp[1] * RS, z: bp[2] * RS }, off = b => { const q = b.numColliders() ? b.collider(0).projectPoint(bpS, true) : null; return !q ? Infinity : q.isInside ? 0 : Math.hypot(q.point.x - bpS.x, q.point.y - bpS.y, q.point.z - bpS.z) / RS; };
    const away = bodies.map(b => (b ? off(b) : Infinity)); bodies.forEach((b, k) => { if (b?.numColliders() && away[k] > 0.5 * R) b.collider(0).setCollisionGroups(0x00040009); });
    const kv = motion[near.k], buried = kv && near.d < 1.2 * R && (gripped[near.k] || away[near.k] <= 0.5 * R), rel = kv ? ballState.v.map((x, c) => x - kv.velocity[c]) : [0, 0, 0], sp = Math.hypot(...rel);
    let blocked = sp < 1.5;
    if (buried && !blocked && sp < 10) for (let v = 0; v < V && !blocked; v++) {
      if (M.piece[v] !== near.k) continue;
      const q = [0, 1, 2].map(e => X[v * 3 + e] - bp[e]), s = (q[0] * rel[0] + q[1] * rel[1] + q[2] * rel[2]) / sp;
      blocked = s > R && Math.hypot(q[0] - s * rel[0] / sp, q[1] - s * rel[1] / sp, q[2] - s * rel[2] / sp) < 0.5 * R;
    }
    const stuck = buried && blocked ? { k: near.k, off: bp.map((x, c) => x - kv.com[c]) } : null;
    if (stuck && !gripped[near.k]) { const m = kv.mass + MB, w = kv.velocity.map((x, c) => (x * kv.mass + ballState.v[c] * MB) / m * RS); bodies[near.k].setLinvel({ x: w[0], y: w[1], z: w[2] }, true); }
    let ballBody = null;
    if (!stuck) { ballBody = world.createRigidBody(RP.RigidBodyDesc.dynamic().setTranslation(...bp.map(x => x * RS)).setLinvel(...ballState.v.map(x => x * RS)).setCcdEnabled(true)); world.createCollider(RP.ColliderDesc.ball(R * RS).setMass(MB).setFriction(0.3).setRestitution(0.4).setCollisionGroups(0x00080005), ballBody); }
    rigid = { world, bodies, motion, ballBody, stuck, P, solid: res.solid, since: 0 };
    mesh.visible = false; flying.visible = true; rigidPose(); holding = false;
    events.push({ t, kind: solidP > 8 ? 'shatter' : solidP > 1 ? 'break' : 'split', p: C, speed: 0, energy: 0, count: solidP, material: spec.material });
  }
  const turn = (q, v) => { const tx = 2 * (q.y * v[2] - q.z * v[1]), ty = 2 * (q.z * v[0] - q.x * v[2]), tz = 2 * (q.x * v[1] - q.y * v[0]); return [v[0] + q.w * tx + q.y * tz - q.z * ty, v[1] + q.w * ty + q.z * tx - q.x * tz, v[2] + q.w * tz + q.x * ty - q.y * tx]; };
  function rigidStep(dt) {
    const w = rigid.world, n = Math.min(20, Math.max(1, Math.ceil(dt / 0.001))); w.timestep = dt / n;
    for (let k = 0; k < n; k++) w.step();
    rigid.since += dt;
  }
  function rigidPose() {
    const { bodies, motion, ballBody, stuck, P, solid, since } = rigid, A = xf.value.array;
    // (what the crack bands crushed, meshed after the pieces, crumbles: drawn shrinking to nothing in CRUMBLE)
    const left = Math.max(0, 1 - since / CRUMBLE);
    for (let k = 0; k < P; k++) {
      const b = bodies[k]; if (!b) { A[k * 8 + 3] = 0; continue; }
      const p = b.translation(), q = b.rotation(), sc = k < solid ? 1 : left, c = turn(q, motion[k].com.map(x => x * sc));
      A[k * 8] = p.x / RS - c[0]; A[k * 8 + 1] = p.y / RS - c[1]; A[k * 8 + 2] = p.z / RS - c[2]; A[k * 8 + 3] = sc;
      A[k * 8 + 4] = q.x; A[k * 8 + 5] = q.y; A[k * 8 + 6] = q.z; A[k * 8 + 7] = q.w;
    }
    xf.value.needsUpdate = true;
    const from = ballBody ?? bodies[stuck.k], p = from.translation(), v = from.linvel(), o = ballBody ? [0, 0, 0] : turn(from.rotation(), stuck.off);
    ballState = { p: [p.x / RS + o[0] + C[0], p.y / RS + o[1] + C[1], p.z / RS + o[2] + C[2]], v: [v.x / RS, v.y / RS, v.z / RS] };
  }

  const inst = {
    group, duration: Infinity, fps: 0, ballOut: null,
    step(dt) {
      const t0 = performance.now(), gap = t0 - lastStep; lastStep = t0;
      if (!solver || holding) return 0;
      if (!started) {
        // free flight until the ball is about to touch, and no farther
        const h = Math.min(dt, Math.max(0, (front - ballState.p[0]) / Math.max(1e-6, ballState.v[0]))), nb = free(ballState, h);
        if (h < dt) {
          started = true; tContact = t + h;
          solver.setColliders(colliders(nb.p.map((x, c) => x - C[c]), nb.v));
          events.push({ t: tContact, kind: 'hit', p: [front + R, nb.p[1], nb.p[2]], speed: Math.hypot(...nb.v), energy: 0.5 * MB * nb.v.reduce((s, x) => s + x * x, 0), material: spec.material });
        }
        ballState = nb; t += h; lastMs = performance.now() - t0; return h;
      }
      if (rigid) { rigidStep(dt); rigidPose(); t += dt; lastSubs = 0; lastMs = performance.now() - t0; return dt; }
      // the MPM: as many substeps as dt needs, but no more than the GPU does in a frame: fewer when the page's frames come
      // slower than 30 a second, more again when they come faster than 45
      if (gap > 33) pace = Math.max(0.1, pace * 0.85); else if (gap < 22) pace = Math.min(1, pace * 1.05);
      const h = solver.dtMax(CFL, 60), n = Math.max(1, Math.min(Math.ceil(dt / h), Math.round((spec.liveSubs ?? 120) * pace))), took = Math.min(dt, n * h);
      solver.step(took, n); lastSubs = n;
      t += took; stepsSinceCut++;
      crushOn.value = Math.min(1, (t - tContact) / 3e-4);
      if (!reading) { reading = true; solver.readColliders().then(c => { if (!rigid) lastCols = c; reading = false; }); }
      if (lastCols) { const b = lastCols[0]; ballState = { p: b.p0.map((x, c) => x + C[c]), v: b.velocity }; }
      if (!inst.ballOut && ballState.p[0] >= st.window.exit) inst.ballOut = { t, p: ballState.p, v: ballState.v };
      cutThisStep = false;
      if (!handed && !cutting) { if (t - tContact > spec.tMPM) handoff(); else if (stepsSinceCut > 12) { stepsSinceCut = 0; cutThisStep = true; recut(); } }
      lastMs = performance.now() - t0;
      return took;
    },
    ball() { return ballState; },
    events(t0, t1) { const lo = Math.min(t0, t1), hi = Math.max(t0, t1); return events.filter(e => e.t >= lo && e.t < hi); },
    async warm(r, camera) {
      if (!solver) {
        const min = spec.box.min.map((x, c) => x + C[c]), max = spec.box.max.map((x, c) => x + C[c]);
        [maps] = await Promise.all([solidMaps(THREE, id, { min, max }).catch(() => null), rapier()]);
        build();
      }
      // (one substep now, the ball far off, so the compute pipelines are compiled under the loading bar, not at the hit)
      solver.step(1e-9, 1); await solver.readColliders(); solver.U.time.value = 0;
      flying.visible = true; await renderer.compileAsync(group, camera, ctx.scene); flying.visible = false;
    },
    stats: () => ({ ms: lastMs, subs: lastSubs, pieces: rigid ? Math.min(rigid.P, rigid.solid) : pieces, particles: f?.mat.length ?? 0, triangles: mesh ? mesh.geometry.index.count / 3 : 0, phase: !started ? 'flight' : rigid ? 'rigid' : handed ? 'handoff' : 'mpm', cut: cutThisStep }),
    // (for the checks: how fast the pieces go, and what each weighs)
    pieces: () => (rigid ? rigid.motion.slice(0, rigid.solid).map((m, k) => m && { mass: m.mass, v: m.velocity, w: m.angular, held: rigid.bodies[k]?.isFixed() }) : null),
    dispose() { worker?.terminate(); rigid?.world.free(); for (const m of [mesh, flying]) { m?.geometry.dispose(); m?.material.dispose(); } },
  };
  return inst;
}
