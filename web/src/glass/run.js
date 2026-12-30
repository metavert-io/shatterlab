// The glass stations' runs, the same code for a bake (node) and a live shot (the page): the pane from lab.json, the ball
// flown to it, the fracture (Daedala's glass solver), the pieces launched with the ball's momentum and flown
// (glass-shards), the ball after, and the events for sound and dust.
//
//   paneOf(station) -> { frame, width, height, thickness, clamps, face }   (the pane's axes: u = -z, v = y, N = +x)
//   createRun(station, lab, ballIn, { kind, record, seed, rapier }) -> run: { step(dt), time, imp, fracture, shards, ball(t),
//     ballOut, lines, events(t0, t1), pieces(), pose(i, p, q), done }
//   With rapier (Rapier, loaded: await loadRapier()), the shards are rigid bodies that collide with each other, the stands, the rail
//   and the floor, and strike the other targets (passing through the hole the ball has made in one once it is there);
//   without, they fly exactly between floor strikes (glass-shards' createShards) and break up at the next target.
//   collidersOf(station, lab, ballIn) -> { statics, gates, studio }: what stands round a station, for the shards.
import { annealedFractureJob, temperedFracture, en12150Count, z97Largest } from 'daedala/solvers/glass-cracks';
import { createShards, createShardsJob, launchAnnealedJob, launchTemperedJob } from 'daedala/solvers/glass-shards';
import { createShardWorldJob } from 'daedala/solvers/glass-shards';

// Rapier, loaded once (the page's and the bake's own copy: @dimforge/rapier3d-simd-compat)
let rapier = null;
export function loadRapier() {
  return (rapier ??= import('@dimforge/rapier3d-simd-compat').then(async m => {
    const R = m.default ?? m; await R.init();
    // (a few steps of a small world with hulls in contact, so the first shot's first step does not pay for warming up)
    const w = new R.World({ x: 0, y: -9.81, z: 0 }); w.lengthUnit = 0.25; w.timestep = 1 / 1000;
    const pts = Float32Array.from([0, 0, 0, 0.02, 0, 0, 0, 0.02, 0, 0, 0, 0.004, 0.02, 0, 0.004, 0, 0.02, 0.004]);
    w.createCollider(R.ColliderDesc.cuboid(1, 0.01, 1), w.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(0, -0.01, 0)));
    for (let k = 0; k < 24; k++) w.createCollider(R.ColliderDesc.convexHull(pts).setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS), w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation((k % 5) * 0.021, 0.02 + Math.floor(k / 5) * 0.005, 0).setCcdEnabled(true)));
    const q = new R.EventQueue(true); for (let k = 0; k < 30; k++) { w.step(q); q.drainContactForceEvents(() => {}); }
    w.free(); q.free?.();
    return R;
  }));
}

export const G = 9.81;

export function paneOf(station) {
  const c = station.centre, [th, hgt, wid] = station.target.size;
  const frame = { origin: c.slice(), U: [0, 0, -1], V: [0, 1, 0], N: [1, 0, 0] };
  // the clamps in the pane's own coordinates (u = -(z - cz), v = y - cy)
  const clamps = (station.stand?.clamps ?? []).map(b => {
    const z0 = b.centre[2] - b.size[2] / 2, z1 = b.centre[2] + b.size[2] / 2, y0 = b.centre[1] - b.size[1] / 2, y1 = b.centre[1] + b.size[1] / 2;
    return { min: [-(z1 - c[2]), y0 - c[1]], max: [-(z0 - c[2]), y1 - c[1]] };
  });
  return { frame, width: wid, height: hgt, thickness: th, clamps, face: c[0] - th / 2 };
}

// the ball from the entry plane to the pane's struck face (gravity; drag over 0.3 m is under 0.1 %)
export function impactOf(pane, ballIn, R) {
  const [x0, y0, z0] = ballIn.p, [vx, vy, vz] = ballIn.v;
  const t = (pane.face - R - x0) / vx;
  const p = [x0 + vx * t, y0 + vy * t - G * t * t / 2, z0 + vz * t], v = [vx, vy - G * t, vz];
  const c = pane.frame.origin;
  return { t, p, v, u: -(p[2] - c[2]), vv: p[1] - c[1] };
}

export function ballInOf(station, lab) {
  const s = station.nominal.speedIn, a = lab.cannon.aim, x = station.window.entry;
  // on the path at the entry plane: the nearest point of lab.path
  let best = lab.path[0]; for (const p of lab.path) if (Math.abs(p[0] - x) < Math.abs(best[0] - x)) best = p;
  return { t: 0, p: [x, best[1], best[2]], v: [a[0] * s, a[1] * s, a[2] * s] };
}

export function createRun(station, lab, ballIn, { kind, record = false, seed = 1, rapier: RP = null } = {}) {
  const pane = paneOf(station), R = lab.ball.diameter / 2, mb = lab.ball.mass;
  const imp = impactOf(pane, ballIn, R);
  let time = 0, fr = null, L = null, S = null, ballAfter = null, lines = null, begun = false;
  const events = [];
  const run = { pane, imp, kind, get time() { return time; }, events: () => events, get fracture() { return fr; }, get shards() { return S; }, get launch() { return L; }, get lines() { return lines; }, get started() { return begun; },
    // how far the rigid bodies are ahead of the run's time, s: they go a whole step (1 ms live) at a time
    get ahead() { return S?.rigid && begun ? Math.max(0, S.time - (time - imp.t)) : 0; } };

  // the work, in slices: the impact is known before the ball arrives, so the break is worked out while it flies there
  // (a page gives it a few milliseconds a frame; a bake runs it straight through)
  const cost = { fracture: 0, launch: 0, shards: 0, lines: 0 };
  function* work() {
    run.phase = 'fracture';
    const speed = imp.v[0];   // normal to the pane (N = +x)
    let t0 = performance.now();
    // (tempered glass's dicing is the pane's own, whatever strikes it: one pattern, kept, the front's times new each shot)
    if (kind === 'tempered') { fr = temperedFracture({ width: pane.width, height: pane.height, thickness: pane.thickness, impact: [imp.u, imp.vv], surface: 100e6, seed: 1 }); }
    else { const job = annealedFractureJob({ width: pane.width, height: pane.height, thickness: pane.thickness, impact: [imp.u, imp.vv], speed, ball: { radius: R, E: lab.ball.E, nu: lab.ball.nu }, seed }, 300); let r = job.next(); while (!r.done) { yield; r = job.next(); } fr = r.value; }
    cost.fracture = performance.now() - t0; run.phase = 'launch'; yield; t0 = performance.now();
    L = kind === 'tempered' ? yield* launchTemperedJob(fr, { frame: pane.frame, ball: { v: imp.v, mass: mb, radius: R }, clamps: pane.clamps, seed: seed + 8 }) : yield* launchAnnealedJob(fr, { frame: pane.frame, ball: { v: imp.v, mass: mb, radius: R }, clamps: pane.clamps, seed: seed + 4 });
    cost.launch = performance.now() - t0; run.phase = 'shards'; yield; t0 = performance.now();
    // (Rapier may be given as a getter while it loads: wait for it a moment, else fly the pieces exactly)
    if (typeof RP === 'function') { const g0 = RP, w0 = performance.now(); let got = g0(); while (!got && performance.now() - w0 < 1500) { yield; got = g0(); } RP = got; }
    if (RP) {
      // rigid bodies that collide (glass-rigid): every piece a body for annealed glass (the pieces driven out push their
      // neighbours); a tempered pane's fragments become bodies only as they are let go (see the README)
      const C = collidersOf(station, lab, ballIn), temp = kind === 'tempered';
      const wj = createShardWorldJob(RP, { pieces: L.pieces, frame: pane.frame, thickness: pane.thickness, seed: seed + 2, maxGen: temp ? 0 : 3, statics: C.statics, gates: C.gates, studio: C.studio,
        lazy: temp, gap: temp ? 0.00015 : record ? 0.0003 : 0.0006, dt: record ? (temp ? 1 / 500 : 1 / 2000) : 1 / 1000, record: record ? (temp ? { mid: 120, slow: 30 } : {}) : null }, 40);
      let r = wj.next(); while (!r.done) { yield; r = wj.next(); } S = r.value; S.rigid = true;
    } else S = yield* createShardsJob({ pieces: L.pieces, frame: pane.frame, thickness: pane.thickness, record, seed: seed + 2, maxGen: kind === 'tempered' ? 0 : 3, bounds: boundsOf(station, lab) }, 1500);
    cost.shards = performance.now() - t0; run.phase = 'lines'; yield; t0 = performance.now();
    ballAfter = L.ball;
    lines = yield* crackLinesJob(fr, L, kind, pane);
    cost.lines = performance.now() - t0;
  }
  const job = work();
  let ready = false;
  run.cost = cost;
  // work for up to `ms` milliseconds; true once the break is worked out
  run.prepare = (ms = Infinity) => { const end = performance.now() + ms; while (!ready && performance.now() < end) { const a = performance.now(); if (job.next().done) ready = true; const d = performance.now() - a; if (globalThis.__glassProbe && d > 6) (globalThis.__glassProbe.slices ??= []).push({ phase: run.phase, ms: +d.toFixed(1) }); } return ready; };
  const start = () => {
    run.prepare();
    // events: the cracks, then the break (the plug and the shards in the ball's path go), from the first contact
    if (kind === 'tempered') {
      events.push({ t: imp.t, kind: 'crack', p: imp.p, speed: fr.front, energy: fr.U * pane.width * pane.height * pane.thickness, mass: 0, size: fr.delta, count: fr.cells.length, material: 'tempered glass' });
      events.push({ t: imp.t + Math.hypot(pane.width, pane.height) / 2 / fr.front, kind: 'shatter', p: imp.p, speed: fr.front, energy: fr.U * pane.width * pane.height * pane.thickness, mass: fr.cells.reduce((a, c) => a + c.area, 0) * pane.thickness * 2500, size: fr.delta, count: fr.cells.length, material: 'tempered glass' });
    } else {
      for (const e of fr.events) events.push({ t: imp.t + e.t, kind: 'crack', p: world(pane, e.u, e.v), speed: e.speed, energy: 0, mass: 0, size: 0, count: e.count, material: 'annealed glass' });
      const moving = L.pieces.filter(p => !p.held && p.t < 0.001);
      events.push({ t: imp.t + 5e-6, kind: 'shatter', p: imp.p, speed: imp.v[0], energy: 0.5 * mb * (imp.v[0] ** 2 - ballAfter[0] ** 2), mass: moving.reduce((a, p) => a + p.m, 0), size: 0.05, count: moving.length, material: 'annealed glass' });
    }
    events.push({ t: imp.t, kind: 'hit', p: imp.p, speed: imp.v[0], energy: 0.5 * mb * imp.v[0] ** 2, mass: mb, size: 2 * R, material: 'steel on glass' });
  };

  // tempered fragments strike the floor by the thousand: one event every 5 ms with their count
  let bucket = null;
  const takeEvents = () => {
    for (const e of S.events) {
      const ev = { ...e, t: e.t + imp.t, material: kind === 'tempered' ? 'tempered glass' : 'annealed glass' };
      if (kind === 'tempered' && e.kind === 'hit') {
        if (!bucket || ev.t - bucket.t > 0.005) { bucket = { ...ev, count: 0, energy: 0, mass: 0 }; events.push(bucket); }
        bucket.count++; bucket.energy += ev.energy; bucket.mass += ev.mass; bucket.speed = Math.max(bucket.speed, ev.speed);
      } else events.push(ev);
    }
  };

  run.step = (dt, budget = Infinity, hold = false) => {
    let t1 = time + dt;
    if (hold && t1 >= imp.t) t1 = Math.max(time, imp.t - 1e-9);   // (the page is still building what it will show)
    // (live: the break is worked out a few milliseconds a frame as the ball flies in; if it is not ready by the contact,
    // the run waits at the contact for it)
    if (!ready && budget < Infinity) { run.prepare(budget); if (!ready && t1 >= imp.t) t1 = Math.max(time, imp.t - 1e-9); }
    if (!begun && t1 >= imp.t) { start(); begun = true; }
    if (begun) {
      const target = t1 - imp.t;
      if (S.rigid && budget < Infinity) {
        // (live rigid bodies: a millisecond of sim at a time within the frame's budget; the run falls behind the page for
        // a few frames round the contact rather than stall it, and catches up as the pieces settle)
        const end = performance.now() + Math.max(budget, 3);
        while (S.time < target - 1e-9 && performance.now() < end) { S.step(Math.min(0.001, target - S.time)); takeEvents(); }
        t1 = Math.min(t1, imp.t + S.time);
      } else if (target > S.time) { S.step(target - S.time); takeEvents(); }
    }
    time = t1;
  };
  run.runTo = (t, chunk = 0.002) => { while (time < t - 1e-12) run.step(Math.min(chunk, t - time)); };
  Object.defineProperty(run, 'ready', { get: () => ready });

  run.ball = t => {
    if (t < imp.t) { const [x0, y0, z0] = ballIn.p, [vx, vy, vz] = ballIn.v; return { p: [x0 + vx * t, y0 + vy * t - G * t * t / 2, z0 + vz * t], v: [vx, vy - G * t, vz] }; }
    const v1 = ballAfter ?? imp.v, tau = t - imp.t;
    return { p: [imp.p[0] + v1[0] * tau, imp.p[1] + v1[1] * tau - G * tau * tau / 2, imp.p[2] + v1[2] * tau], v: [v1[0], v1[1] - G * tau, v1[2]] };
  };
  run.ballOut = () => {
    const v1 = ballAfter ?? imp.v, x1 = station.window.exit, tau = (x1 - imp.p[0]) / v1[0], b = run.ball(imp.t + tau);
    return { t: imp.t + tau, p: b.p, v: b.v };
  };
  run.checks = () => checksOf(run, lab);
  return run;
}

// What the shards meet round a station (world boxes): every station's stand (the uprights, top bar and feet of a frame or
// beam, its clamps' jaws either side of its target, a table's top), the rail, and the studio's walls; every other
// station's target as a gate whose hole (the ball's radius and 15 mm more: chosen) opens where and when the ball goes
// through it (from lab.json's nominal times: in this station's time, from the ball at its entry plane); and the studio,
// outside which a piece is gone.
export function collidersOf(station, lab, ballIn) {
  const statics = [], gates = [], rail = lab.studio.rail, tube = 0.04, R = lab.ball.diameter / 2;
  const box = (c, sz) => statics.push({ min: c.map((x, k) => x - sz[k] / 2), max: c.map((x, k) => x + sz[k] / 2) });
  if (rail) box([(rail.from + rail.to) / 2, rail.y + rail.height / 2, rail.z], [rail.to - rail.from, rail.height, rail.width]);
  const t0 = station.nominal.t - (station.centre[0] - station.window.entry) / station.nominal.speedIn;
  for (const st of lab.stations) {
    const c = st.centre, S = st.stand, T = st.target, base = rail ? rail.y + rail.height : 0;
    if ((S.kind === 'frame' || S.kind === 'beam') && S.uprights) {
      const z0 = S.uprights[0][2], z1 = S.uprights[1][2];
      for (const zz of [z0, z1]) box([c[0], (base + S.top) / 2, zz], [tube, S.top - base, tube]);
      box([c[0], S.top - tube / 2, (z0 + z1) / 2], [tube, tube, z1 - z0 + tube]);
      box([c[0], base + 0.02, (z0 + z1) / 2], [0.04, 0.04, z1 - z0 + 0.36]);
    }
    if (S.kind === 'table' && S.size) box([c[0], S.top - 0.006, c[2]], [S.size[0], 0.012, S.size[1]]);
    const tlo = [0, 1, 2].map(k => c[k] + T.min[k]), thi = [0, 1, 2].map(k => c[k] + T.max[k]);
    for (const b of S.clamps ?? []) {
      // (the jaws either side of the target, across x, or z for a vise)
      const ax = S.kind === 'vise' ? 2 : 0, lo = b.centre.map((x, k) => x - b.size[k] / 2), hi = b.centre.map((x, k) => x + b.size[k] / 2);
      const a = [...lo], bb = [...hi]; a[ax] = tlo[ax] - 0.012; bb[ax] = tlo[ax] - 0.0003; statics.push({ min: a, max: bb });
      const a2 = [...lo], b2 = [...hi]; a2[ax] = thi[ax] + 0.0003; b2[ax] = thi[ax] + 0.012; statics.push({ min: a2, max: b2 });
    }
    if (st.id === station.id) continue;
    const tc = st.nominal.t - t0 + (st.impact[0] - st.centre[0]) / st.nominal.speedIn;
    gates.push({ id: st.id, min: tlo, max: thi, hole: { at: st.impact.slice(), r: R + 0.015, t: tc } });
  }
  const F = lab.studio.floor, B = lab.studio.backdrop;
  const studio = { min: [F.min[0], -0.05, Math.max(F.min[2], B ? B.z : F.min[2])], max: [F.max[0], lab.studio.ceiling ?? 6.5, F.max[2]] };
  return { statics, gates, studio };
}

// what stands either side of a station along the line: the struck face of the next target and the back of the one
// before (or the cannon's muzzle): a piece flung that far breaks up against it
export function boundsOf(station, lab) {
  const S = [...lab.stations].sort((a, b) => a.centre[0] - b.centre[0]), k = S.findIndex(s => s.id === station.id);
  const next = S[k + 1], prev = S[k - 1];
  return [prev ? prev.centre[0] + prev.target.max[0] : lab.cannon.muzzle[0], next ? next.centre[0] + next.target.min[0] : lab.studio.floor.max[0]];
}

export const world = (pane, u, v, z = 0) => { const F = pane.frame; return [0, 1, 2].map(k => F.origin[k] + F.U[k] * u + F.V[k] * v + F.N[k] * z); };

// the crack lines to draw: each with the time it fades (when a piece on either side of it has moved off); a job that
// yields every 1,500 of a tempered pane's cells
export function crackLinesOf(fr, L, kind, pane) { const it = crackLinesJob(fr, L, kind, pane); let r = it.next(); while (!r.done) r = it.next(); return r.value; }
function* crackLinesJob(fr, L, kind, pane) {
  const out = [];
  if (kind === 'tempered') {
    // every cell's sides, each once, with the front's times at its ends; it fades when either cell goes
    const seen = new Map();
    for (let k = 0; k < fr.cells.length; k++) {
      if (k && k % 1500 === 0) yield k;
      const cl = fr.cells[k];
      const P = cl.poly, n = P.length / 2, rel = L.pieces[k].held ? 1e9 : L.pieces[k].t;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, key = Math.round((P[i * 2] + P[j * 2]) * 2e4) + ',' + Math.round((P[i * 2 + 1] + P[j * 2 + 1]) * 2e4);
        const was = seen.get(key);
        if (was) { was.release = Math.min(was.release, rel); continue; }
        const l = { pts: [P[i * 2], P[i * 2 + 1], cl.times[i], P[j * 2], P[j * 2 + 1], cl.times[j]], release: rel, kind: 'dice' };
        seen.set(key, l); out.push(l);
      }
    }
    // the pane's own edges are not cracks
    const W = pane.width / 2 - 1e-6, H = pane.height / 2 - 1e-6;
    return out.filter(l => !((Math.abs(l.pts[0]) >= W && Math.abs(l.pts[3]) >= W && l.pts[0] === l.pts[3]) || (Math.abs(l.pts[1]) >= H && Math.abs(l.pts[4]) >= H && l.pts[1] === l.pts[4])));
  }
  // annealed: which piece lies either side of each line's middle (a grid of the pieces' boxes to look them up)
  const pieces = L.pieces, boxes = pieces.map(p => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (let k = 0; k < p.front.length; k += 2) { a = Math.min(a, p.front[k], p.back[k]); b = Math.min(b, p.front[k + 1], p.back[k + 1]); c = Math.max(c, p.front[k], p.back[k]); d = Math.max(d, p.front[k + 1], p.back[k + 1]); } return [a, b, c, d]; });
  const inside = (P, x, y) => { let c = false; for (let i = 0, n = P.length / 2, j = n - 1; i < n; j = i++) { const xi = P[i * 2], yi = P[i * 2 + 1], xj = P[j * 2], yj = P[j * 2 + 1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
  const pieceAt = (x, y) => { for (let i = 0; i < pieces.length; i++) { const b = boxes[i]; if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue; const mean = pieces[i].front.map((v, k) => (v + pieces[i].back[k]) / 2); if (inside(mean, x, y)) return i; } return -1; };
  const relOf = i => (i < 0 ? -1 : pieces[i].held ? 1e9 : pieces[i].t);
  // the pieces round the cone's ring (after the plug's wedges in the launch's order)
  let coneRelease = 1e9; fr.shards.forEach((sh, k) => { const p = pieces[fr.plug.length + k]; if (sh.ring && p && !p.held) coneRelease = Math.min(coneRelease, p.t); });
  if (!Number.isFinite(coneRelease) || coneRelease > 1) coneRelease = 0;
  let done = 0;
  for (const l of fr.lines) {
    if (++done % 40 === 0) yield done;
    const p = l.pts, n = p.length / 3, m = Math.max(1, Math.floor(n / 2));
    const ax = p[(m - 1) * 3], ay = p[(m - 1) * 3 + 1], bx = p[m * 3], by = p[m * 3 + 1], L2 = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / L2 * 6e-4, ny = (bx - ax) / L2 * 6e-4, mx = (ax + bx) / 2, my = (ay + by) / 2;
    // (a side with no piece found, at a corner of the thinned outline: the crack goes when the pieces near it have)
    const ra = relOf(pieceAt(mx + nx, my + ny)), rb = relOf(pieceAt(mx - nx, my - ny)), last = p[p.length - 1] + 0.012;
    // (the cone's ring stays until the glass round it is driven out: the crater it leaves on the back face shows meanwhile)
    const rel = l.kind === 'cone' ? coneRelease : Math.min(ra < 0 ? last : ra, rb < 0 ? last : rb);
    out.push({ pts: p, release: rel, kind: l.kind, cone: l.kind === 'cone' ? { front: fr.cone.front, back: fr.cone.back, mid: fr.cone.mid, c: fr.impact } : null });
  }
  return out;
}

// the measured checks for a run, against their sources (see the README's glass section)
export function checksOf(run, lab) {
  const fr = run.fracture, L = run.launch, mb = lab.ball.mass, out = {};
  if (!fr) return out;
  const dp = run.imp.v.map((x, k) => (x - L.ball[k]) * mb);
  out.momentum = { ballLoss: dp, pieces: L.transferred, error: Math.hypot(...dp.map((x, k) => x - L.transferred[k])) / (mb * Math.hypot(...run.imp.v)) };
  out.retention = L.ball[0] / run.imp.v[0];
  if (run.kind === 'tempered') {
    const en = en12150Count(fr.cells, { width: fr.width, height: fr.height, impact: fr.impact });
    const z = z97Largest(fr.cells, { thickness: fr.thickness });
    out.fragments = { delta: fr.delta, U: fr.U, en12150: en.count, en12150At: en.at, z97Mass: z.mass, z97Limit: z.limit, frontSpeed: fr.front, cells: fr.cells.length };
  } else {
    const radialFar = fr.cracks.filter(c => c.kind !== 'ring' && c.reach > 2 * fr.rCore).length;
    out.cracks = { frontSpeed: fr.stats.frontSpeed, vMax: fr.stats.vMax, N0: fr.N0, law: fr.nLaw, radialFar, branches: fr.stats.branches, coneAngle: Math.atan2(fr.thickness, fr.cone.back - fr.cone.front) * 180 / Math.PI, coneLaw: fr.cone.angle, shards: fr.shards.length, plug: fr.plug.length };
  }
  return out;
}
