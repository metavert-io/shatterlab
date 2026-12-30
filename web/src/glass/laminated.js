// The laminated pane (3 mm + 0.76 mm PVB + 3 mm): both plies cracked by Daedala's glass network, the fragments on a PVB
// sheet (daedala/solvers/glass-laminate, on the cloth solver) that bulges round the ball and holds it, or tears and lets it
// through. Live: step(dt); baked: the pieces' poses kept at 1,000 frames a second through the impact (the first 0.1 s),
// 240 to 0.3 s and 120 after, played back at any time (interpolated between frames).
import { createLaminateJob, laminatePly } from 'daedala/solvers/glass-laminate';
import { annealedFractureJob } from 'daedala/solvers/glass-cracks';
import { paneOf, impactOf, ballInOf, G } from './run.js';
import { createGlassView, dustFrom, loadGlassEnvironment } from './view.js';
import { crackFaces, crackLines, interlayerBridges, interlayerEdge } from 'daedala/nodes/broken-glass';

export const FRAME_FAST = 1000, FRAME_SLOW = 240, FAST_FOR = 0.1;
// the interlayer's whitening under the pane's probe: its reflection of the lab scaled (chosen, by eye and measured: under
// the probe as captured the whitening came out 44 % dimmer than under the studio photograph, which made it lace; at 2,
// some 30 % dimmer, and lit by the way each crack runs to the lights)
export const BRIDGE_PROBE_SCALE = 2;

// the cracks of both plies, each in its own ply (they fade once the sheet has begun to bulge: the pieces' own edges show
// the cracks from then on)
export function linesOf(L) {
  const lines = [];
  L.plies.forEach((fr, k) => { for (const l of fr.lines) lines.push({ ...l, ply: k, release: L.tEndCracks + 0.0004, cone: l.kind === 'cone' ? { front: fr.cone.front, back: fr.cone.back, mid: fr.cone.mid, c: fr.impact } : null }); });
  return lines;
}

// a laminated run: the ball flown to the pane, then the laminate from first contact
export function createLaminatedRun(station, lab, ballIn, { seed = 1, spacing = 0.01, slowStep } = {}) {
  const pane = paneOf(station), R = lab.ball.diameter / 2, mb = lab.ball.mass, imp = impactOf(pane, ballIn, R);
  let L = null, time = 0, cost = 0, lines = null;
  const events = [];
  const run = { pane, imp, get time() { return time; }, get lam() { return L; }, get lines() { return lines; }, events: () => events, get started() { return !!L; } };
  // the plies' networks worked out while the ball flies in (a few milliseconds a frame), then the sheet at the contact
  const opts = { width: pane.width, height: pane.height, frame: pane.frame, impact: [imp.u, imp.vv], ball: { p: imp.p, v: imp.v, mass: mb, radius: R }, spacing, seed, speed: Math.max(Math.abs(imp.v[0]), 0.5), ...(slowStep ? { slowStep } : {}) };
  // the plies' networks and then the laminate itself, in slices, while the ball flies in (it needs only the impact, known
  // when the ball is fired); the run waits at the contact if they are not done by then
  let fractures = null, built = null, ready = false;
  function* work() {
    const out = []; for (const k of [0, 1]) { const job = annealedFractureJob(laminatePly(opts, k), 300); let r = job.next(); while (!r.done) { yield; r = job.next(); } out.push(r.value); }
    fractures = out;
    // (a few substeps of a tiny laminate first, so the sheet's code is warm before the real one's first step at the
    // contact; its result is thrown away)
    { const w = createLaminateJob({ ...opts, width: 0.06, height: 0.06, fractures: [{ plug: [], shards: [], stats: { tLast: 0 } }, { plug: [], shards: [], stats: { tLast: 0 } }] }); let q = w.next(); while (!q.done) q = w.next(); yield; for (let k = 0; k < 4; k++) { q.value.step(4e-5); yield; } }
    const t0 = performance.now(), lj = createLaminateJob({ ...opts, fractures }); let r = lj.next();
    while (!r.done) { yield; r = lj.next(); }
    built = r.value; cost = performance.now() - t0;
  }
  const job = work();
  run.prepare = (ms = Infinity) => { const end = performance.now() + ms; while (!ready && performance.now() < end) if (job.next().done) ready = true; return ready; };
  Object.defineProperty(run, 'ready', { get: () => ready });
  const start = () => {
    run.prepare();
    L = built;
    // the cracks of both plies, each in its own ply (they fade once the sheet has begun to bulge: the pieces' own edges show
    // the cracks from then on)
    lines = linesOf(L);
    events.push({ t: imp.t, kind: 'hit', p: imp.p, speed: imp.v[0], energy: 0.5 * mb * imp.v[0] ** 2, mass: mb, size: 2 * R, material: 'steel on glass' });
    for (const fr of L.plies) for (const e of fr.events) events.push({ t: imp.t + e.t, kind: 'crack', p: imp.p, speed: e.speed, energy: 0, mass: 0, size: 0, count: e.count, material: 'laminated glass' });
  };
  // budget: milliseconds this call may work (live); the run waits at the contact for the plies, and lags the page while
  // the sheet's fast phase costs more than the budget (it catches up once the ball has gone through or stopped)
  run.step = (dt, budget = Infinity, hold = false) => {
    let t1 = time + dt;
    if (hold && !L && t1 >= imp.t) t1 = Math.max(time, imp.t - 1e-9);   // (the page is still putting the pieces in)
    if (!L && budget < Infinity) { run.prepare(budget); if (!ready && t1 >= imp.t) t1 = Math.max(time, imp.t - 1e-9); }
    if (!L && t1 >= imp.t) start();
    if (L) {
      const target = t1 - imp.t, end = performance.now() + budget;
      // (live: two of the sheet's substeps at a time while the ball is on it, so a frame's budget is kept; the bake larger)
      const fastChunk = budget < Infinity ? 4e-5 : 2e-4, slowChunk = budget < Infinity && !L.settled ? 5e-4 : 2e-3;
      while (target > L.time + 1e-12 && performance.now() < end) { L.step(Math.min(target - L.time, L.through || L.held || L.time > 0.05 ? slowChunk : fastChunk)); for (const e of L.events) events.push({ ...e, t: e.t + imp.t }); }
      if (budget === Infinity && target > L.time) { L.step(target - L.time); for (const e of L.events) events.push({ ...e, t: e.t + imp.t }); }
      run.maxSag = Math.max(run.maxSag ?? 0, L.sag());
      t1 = imp.t + L.time;
    }
    time = t1;
  };
  run.ball = t => {
    if (!L || t < imp.t) { const [x0, y0, z0] = ballIn.p, [vx, vy, vz] = ballIn.v; return { p: [x0 + vx * t, y0 + vy * t - G * t * t / 2, z0 + vz * t], v: [vx, vy - G * t, vz] }; }
    // (once it is off the sheet, through it or bounced back, its own flight from there: the sheet may run behind)
    if (L.ball.left) { const b = L.ball.left, tau = Math.max(t - imp.t - b.t, 0); return { p: [b.p[0] + b.v[0] * tau, b.p[1] + b.v[1] * tau - G * tau * tau / 2, b.p[2] + b.v[2] * tau], v: [b.v[0], b.v[1] - G * tau, b.v[2]] }; }
    return { p: L.ball.p.slice(), v: L.ball.v.slice() };
  };
  run.ballOut = () => {
    if (!L) return { t: imp.t + (station.window.exit - imp.p[0]) / imp.v[0], p: [station.window.exit, imp.p[1], imp.p[2]], v: imp.v };
    if (L.held) return { stopped: true, t: imp.t + L.time, p: L.ball.p.slice(), v: L.ball.v.slice() };
    const v = L.ball.v, tau = (station.window.exit - L.ball.p[0]) / Math.max(v[0], 1e-3);
    return { t: imp.t + L.time + tau, p: [station.window.exit, L.ball.p[1] + v[1] * tau - G * tau * tau / 2, L.ball.p[2] + v[2] * tau], v: [v[0], v[1] - G * tau, v[2]] };
  };
  run.checks = () => {
    if (!L) return {};
    // (the ball as it got through, gravity's pull over that time taken out: the sheet's push is what it lost)
    const vb = L.ball.vThrough ?? L.ball.v, tt = L.ball.tThrough ?? L.time, J = L.ball.impulseThrough ?? L.impulse;
    const dp = imp.v.map((x, k) => (x - vb[k] - (k === 1 ? 9.81 * tt : 0)) * mb);
    return { laminated: { torn: L.torn, through: L.through, held: L.held, maxSag: run.maxSag ?? 0, sagNow: L.sag(), ballAfter: vb, retention: vb[0] / imp.v[0], plies: L.plies.map(f => ({ N0: f.N0, law: f.nLaw, frontSpeed: f.stats.frontSpeed })), pieces: L.pieces.length, Et: L.Et, rhoA: L.rhoA }, momentum: { ballLoss: dp, sheet: J, error: Math.hypot(...dp.map((x, k) => x - J[k])) / (mb * Math.hypot(...imp.v)) } };
  };
  run.cost = () => cost;
  run.built = () => built;
  return run;
}

const P = [0, 0, 0], Q = [0, 0, 0, 1];

export function createLaminatedStation(ctx, params = {}) {
  const { THREE, station, lab } = ctx;
  const live = ctx.mode === 'live';
  let view = null, run = null, meta = null, frames = null, times = null, nP = 0, lastMs = 0, dustDone = 0, frameAt = 0, frameLeft = 6, lastPoseT = NaN, viewDone = false, building = null, crackOpts = null, attached = null;
  const liveCracks = [], liveBridges = [], bridgeMats = [];
  const views = [];
  const inst = {
    group: new THREE.Group(), duration: 2.5, fps: FRAME_FAST, ballOut: null,
    pose(t) {
      if (!frames || t === lastPoseT) return;
      lastPoseT = t;
      const t0 = performance.now();
      view.uTime.value = t;
      // the frame before t and the one after
      let lo = 0, hi = times.length - 1; const tt = Math.min(Math.max(t, times[0]), times[hi]);
      while (lo < hi - 1) { const m = (lo + hi) >> 1; if (times[m] <= tt) lo = m; else hi = m; }
      const a = times[lo], b = times[hi], f = b > a ? (tt - a) / (b - a) : 0, A = lo * nP * 7, B = hi * nP * 7;
      for (let i = 0; i < nP; i++) {
        const o1 = A + i * 7, o2 = B + i * 7;
        for (let k = 0; k < 3; k++) P[k] = frames[o1 + k] + (frames[o2 + k] - frames[o1 + k]) * f;
        let d = 0; for (let k = 0; k < 4; k++) d += frames[o1 + 3 + k] * frames[o2 + 3 + k];
        const s = d < 0 ? -1 : 1; let l = 0;
        for (let k = 0; k < 4; k++) { Q[k] = frames[o1 + 3 + k] * (1 - f) + s * frames[o2 + 3 + k] * f; l += Q[k] * Q[k]; }
        l = Math.sqrt(l) || 1; for (let k = 0; k < 4; k++) Q[k] /= l;
        view.transforms.set(i, P, Q, 1);
      }
      view.transforms.update();
      lastMs = performance.now() - t0;
    },
    step(dt) {
      if (!run) return;
      const t0 = performance.now(), from = run.time;
      const now = performance.now(); if (now - frameAt > 12) { frameAt = now; frameLeft = 6; }
      // once the laminate is built (on the ball's way in), its pieces and cracks go into the view a batch a frame; the run
      // waits at the contact until they are all in
      // (each slice of work is begun only while there is room in this frame's few milliseconds: a long one, the sheet's
      // making or a chunk of cracks, then starts near the top of a frame)
      if (run.ready && !viewDone) { if (!building) building = buildView(run.lam ?? run.built()); const tb = performance.now(); while (performance.now() - tb < Math.min(frameLeft, 4)) { if (building.next().done) { viewDone = true; break; } } frameLeft -= performance.now() - tb; }
      const t1 = performance.now(); run.step(dt, Math.max(Math.min(frameLeft, run.ready ? 6 : 3), 0.5), !viewDone); frameLeft -= performance.now() - t1;
      if (run.started && viewDone) {
        const L = run.lam;
        for (let i = 0; i < L.pieces.length; i++) { L.pose(i, P, Q); view.transforms.set(i, P, Q, 1); }
        view.transforms.update();
        const ev = run.events(); if (ev.length > dustDone) { view.dust.emit(dustFrom(ev.slice(dustDone), { ballV: run.imp.v })); dustDone = ev.length; }
        inst.ballOut = run.ballOut();
      }
      view.uTime.value = run.time;
      lastMs = performance.now() - t0;
      return run.time - from;   // (less than dt where the frame's budget was too short: the page's clock goes by this)
    },
    ball(t) {
      if (live) return run ? run.ball(Math.min(t, run.time)) : null;
      if (!meta) return null;
      const b = meta.ballTrack; if (!b) return null;
      // the ball's kept track: the frame times and its places
      let lo = 0, hi = times.length - 1; const tt = Math.min(Math.max(t, 0), times[hi]);
      if (tt < times[0]) { const [x0, y0, z0] = meta.ballIn.p, [vx, vy, vz] = meta.ballIn.v; return { p: [x0 + vx * tt, y0 + vy * tt - 4.905 * tt * tt, z0 + vz * tt], v: [vx, vy - 9.81 * tt, vz] }; }
      while (lo < hi - 1) { const m = (lo + hi) >> 1; if (times[m] <= tt) lo = m; else hi = m; }
      const f = times[hi] > times[lo] ? (tt - times[lo]) / (times[hi] - times[lo]) : 0;
      return { p: [0, 1, 2].map(k => b[lo * 6 + k] + (b[hi * 6 + k] - b[lo * 6 + k]) * f), v: [0, 1, 2].map(k => b[lo * 6 + 3 + k]) };
    },
    events(t0, t1) { const lo = Math.min(t0, t1), hi = Math.max(t0, t1); return (meta ? meta.events : run ? run.events() : []).filter(e => e.t >= lo && e.t < hi); },
    async warm(renderer, camera) {
      await loadGlassEnvironment(ctx);   // (the lab's photographed studio, for the glass, before its view is made)
      if (!live && !frames) {
        const get = async f => { const r = await fetch(ctx.dataUrl + f); if (!r.ok) throw new Error(`${ctx.dataUrl}${f}: ${r.status}`); return r; };
        meta = await (await get('meta.json')).json();
        const [pb, tb, fb, lb] = await Promise.all(['pieces.bin', 'times.bin', 'frames.bin', 'lines.bin'].map(async f => { const a = await (await get(f)).arrayBuffer(); return f === 'frames.bin' ? new Int16Array(a) : new Float32Array(a); }));
        const pieces = []; let k = 1;
        for (let i = 0; i < pb[0]; i++) { const n = pb[k], pc = { ply: pb[k + 3], c: [pb[k + 4], pb[k + 5]] }; k += 6; pc.front = Array.from(pb.subarray(k, k + 2 * n)); k += 2 * n; pc.back = Array.from(pb.subarray(k, k + 2 * n)); k += 2 * n; pc.times = Array.from(pb.subarray(k, k + n)); k += n; pieces.push(pc); }
        // (the kept frames back to metres and unit quaternions)
        nP = pieces.length; times = tb; frames = new Float32Array(fb.length);
        const C = meta.centre, k2 = 1 / meta.posScale;
        for (let j = 0; j < fb.length; j += 7) { for (let q = 0; q < 3; q++) frames[j + q] = fb[j + q] * k2 + C[q]; for (let q = 3; q < 7; q++) frames[j + q] = fb[j + q] / 32767; }
        const lines = []; k = 0; while (k < lb.length) { const n = lb[k], l = { release: lb[k + 1], ply: lb[k + 2] }; k += 3; l.pts = Array.from(lb.subarray(k, k + 3 * n)); k += 3 * n; lines.push(l); }
        meta.ballTrack && (meta.ballTrack = Float32Array.from(meta.ballTrack));
        inst.duration = meta.duration; inst.ballOut = meta.ballOut;
        build(meta.pane, pieces, lines);
        view.dust.emit(dustFrom(meta.events, { ballV: meta.ballIn.v }));
        inst.pose(0);
      }
      // (once the page's probes are captured; the laminate's cracks and edges as captured: brighter, its whitened cracks
      // read as lace)
      view?.useProbes([attached, ...liveCracks.flatMap(c => [c.faces, c.hair])], { crackScale: 1, edgeScale: 1 });
      for (const m of bridgeMats) if (m.envNode && !m.userData.probeScaled) { m.envNode = m.envNode.mul(BRIDGE_PROBE_SCALE); m.userData.probeScaled = true; m.needsUpdate = true; }
      await renderer.compileAsync(inst.group, camera, ctx.scene);
    },
    stats() { return { ms: lastMs, pieces: nP || run?.lam?.pieces.length || 0, particles: 6000, triangles: view?.triangles ?? 0 }; },
    dispose() { inst.group.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); view?.transforms.texture.dispose(); },
  };
  // the view: one pieces mesh for both plies (each piece's thickness is its ply's), the cracks drawn in each ply
  function build(pane, pieces, lines) {
    const ply = pane.ply ?? 0.003;
    view = createGlassView(ctx, { pane: { ...pane, thickness: ply }, pieces, lines: null, capacity: 0, impact: pane.impact });
    view.hideIntact();
    inst.group.add(view.group);
    if (lines) attachCracks(pane, pieces, lines, ply);
    // the interlayer: white where it is drawn out across the cracks, and its cut edge round the pane
    // (lit by the lab round the pane, the probe nearest it, as the glass is: under the studio photograph's even light from
    // every side its whitening came out one white line round every piece, whichever way the crack ran)
    if (lines && !ctx.plainGlass) { const b = interlayerBridges(THREE, lines, pieces, { transforms: view.transforms, plies: [ply, ply] }); if (!ctx.ownStudio && ctx.probes) { ctx.probes.apply(b.material, { at: pane.frame.origin }); bridgeMats.push(b.material); } inst.group.add(b); }
    if (!ctx.plainGlass) inst.group.add(interlayerEdge(THREE, { frame: pane.frame, width: pane.width, height: pane.height }));
  }
  // each crack segment rides on the fragment beside it (same ply): found by a grid of the fragments' boxes
  function attachCracks(pane, pieces, lines, ply) {
    const cell = 0.02, grid = new Map(), keyOf = (x, y) => Math.floor(x / cell) * 1000 + Math.floor(y / cell);
    pieces.forEach((pc, i) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (let k = 0; k < pc.front.length; k += 2) { const x = pc.front[k] + pc.c[0], y = pc.front[k + 1] + pc.c[1]; a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } for (let x = Math.floor(a / cell); x <= Math.floor(c / cell); x++) for (let y = Math.floor(b / cell); y <= Math.floor(d / cell); y++) { const k = x * 1000 + y; (grid.get(k) ?? grid.set(k, []).get(k)).push(i); } });
    const inside = (pc, x, y) => { const P = pc.front; let c = false; for (let i = 0, n = P.length / 2, j = n - 1; i < n; j = i++) { const xi = P[i * 2] + pc.c[0], yi = P[i * 2 + 1] + pc.c[1], xj = P[j * 2] + pc.c[0], yj = P[j * 2 + 1] + pc.c[1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
    const pieceOf = (l, i) => {
      const p = l.pts, mx = (p[i * 3 - 3] + p[i * 3]) / 2, my = (p[i * 3 - 2] + p[i * 3 + 1]) / 2, du = p[i * 3] - p[i * 3 - 3], dv = p[i * 3 + 1] - p[i * 3 - 2], L = Math.hypot(du, dv) || 1;
      for (const s of [1, -1]) { const x = mx - dv / L * 4e-4 * s, y = my + du / L * 4e-4 * s; for (const k of grid.get(keyOf(x, y)) ?? []) { const pc = pieces[k]; if ((pc.ply ?? 0) === (l.ply ?? 0) && inside(pc, x, y)) return { pid: k, c: pc.c }; } }
      return null;
    };
    const L2 = lines.map(l => ({ ...l, release: 1e9 }));
    const faces = crackFaces(THREE, L2, { frame: pane.frame, thickness: ply, time: view.uTime, brightness: 1.0, attach: { transforms: view.transforms, pieceOf }, env: view.env, scale: view.envScale, origin: view.uImpact, fracture: ctx.plainGlass ? false : undefined });
    inst.group.add(faces); attached = faces;
  }
  if (live) {
    // (the bake's 1 cm sheet: PVB's tearing depends on how finely the sheet is drawn, and live keeps the same physics)
    // (the bake's steps throughout, within the frame's budget: the sheet may run behind the page while it moves, and
    // catches up once it has come to rest; the ball, once off it, flies on in real time)
    run = createLaminatedRun(station, lab, params.ballIn, { seed: (Math.random() * 1e6) | 0, spacing: 0.01 });
    const pane = run.pane;
    view = createGlassView(ctx, { pane: { ...pane, thickness: 0.003 }, pieces: [], lines: null, capacity: 1500, vertices: 260000 });
    inst.group.add(view.group);
    // the meshes the shot's cracks will go into (each with a stand-in line now, so its material is compiled with the rest)
    crackOpts = b => ({ frame: pane.frame, thickness: 0.003, time: view.uTime, brightness: b, env: view.env, scale: view.envScale, origin: view.uImpact, fracture: ctx.plainGlass ? false : undefined });
    const stand = [{ pts: [0, 0, 1e9, 0.001, 0, 1e9], release: 1e9 }];
    for (let k = 0; k < 24; k++) { const faces = crackFaces(THREE, stand, crackOpts(1.1)), hair = crackLines(THREE, stand, crackOpts(0.8)); liveCracks.push({ faces, hair }); inst.group.add(faces, hair); }
    // and the interlayer's: its whitening across the cracks (as many meshes, sharing one material, filled a chunk a frame:
    // the whole of it is some 45 ms of work), and its edge round the pane
    if (!ctx.plainGlass) {
      const b0 = interlayerBridges(THREE, [], [], { transforms: view.transforms, plies: [0.003, 0.003] });
      if (!ctx.ownStudio && ctx.probes) { ctx.probes.apply(b0.material, { at: pane.frame.origin }); bridgeMats.push(b0.material); }
      liveBridges.push(b0);
      for (let k = 1; k < 24; k++) { const b = new THREE.Mesh(b0.geometry.clone(), b0.material); b.frustumCulled = false; b.renderOrder = b0.renderOrder; b.name = b0.name; liveBridges.push(b); }
      inst.group.add(...liveBridges, interlayerEdge(THREE, { frame: pane.frame, width: pane.width, height: pane.height }));
    }
    inst.ballOut = run.ballOut();
  }
  // the laminate's pieces into the view (into the room kept for them), a batch at a time, then its cracks
  function* buildView(L) {
    const off = run.imp.t, n = L.pieces.length;
    for (let i = 0; i < n; i++) { const pc = L.pieces[i]; view.addPiece(i, { ...pc, times: (pc.times ?? []).map(x => x + off) }); view.rest(i, pc); if (i % 40 === 39) yield; }
    view.transforms.update(); yield;
    // the cracks, a chunk a frame, each into one of the meshes made (and compiled) when the shot was
    const lines = linesOf(L).map(l => ({ ...l, release: l.release + off, pts: l.pts.map((x, k) => (k % 3 === 2 ? x + off : x)) }));
    const per = Math.ceil(lines.length / liveCracks.length);
    for (let k = 0; k < liveCracks.length; k++) {
      const chunk = lines.slice(k * per, (k + 1) * per); if (!chunk.length) break;
      const { faces, hair } = liveCracks[k], F = crackFaces(THREE, chunk, crackOpts(1.1)), H = crackLines(THREE, chunk, crackOpts(0.8));
      faces.geometry.dispose(); hair.geometry.dispose(); faces.geometry = F.geometry; hair.geometry = H.geometry; F.material.dispose(); H.material.dispose();
      yield;
      if (liveBridges[k]) {
        const B = interlayerBridges(THREE, chunk, L.pieces, { transforms: view.transforms, plies: [0.003, 0.003] });
        liveBridges[k].geometry.dispose(); liveBridges[k].geometry = B.geometry; B.material.dispose();
        yield;
      }
    }
    view.hideIntact();
  }
  return inst;
}
