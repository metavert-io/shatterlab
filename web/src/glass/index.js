// The glass stations' page module (README "The contract"): annealed, tempered and laminated panes, baked (pose(t)) or live
// (step(dt)), from Daedala's glass solvers (daedala/solvers/glass-cracks, glass-shards, glass-laminate) and shading
// (daedala/nodes/broken-glass). create() is synchronous; a baked run's data loads in warm(), which the page awaits.
import { createRun, loadRapier, paneOf } from './run.js';
import { temperedFracture } from 'daedala/solvers/glass-cracks';
import { crackFaces, crackLines } from 'daedala/nodes/broken-glass';

// Rapier for live shots, loaded as the module is (long before anyone fires): an annealed pane's shards collide live; a
// tempered pane's ten thousand fly exactly between floor strikes (as many bodies would not fit a frame)
let RAPIER = null;
loadRapier().then(R => { RAPIER = R; }).catch(e => console.warn(`[glass] Rapier did not load (live shards fly without colliding): ${e.message}`));
import { loadBaked, createGlassView, dustFrom, loadGlassEnvironment } from './view.js';
import { shardPlayer } from 'daedala/solvers/glass-shards';
import { loadRigid } from './frames.js';
import { createLaminatedStation } from './laminated.js';
import { bottleStation } from './bottle.js';

const SOLVER = {
  annealed: 'Glass: a crack network from the impact (Hertzian cone, radial cracks by the measured law, branching, concentric arcs) at 1,510 m/s; shards in flight',
  tempered: 'Glass: tempered dicing by the stored stress (EN 12150 count), the front at 1,466 m/s; fragments in flight',
  laminated: 'Glass: both plies cracked in a spiderweb, held by the PVB interlayer (cloth solver)',
};

export const stations = [
  { ids: ['annealed'], solver: SOLVER.annealed, create: (ctx, params) => createGlassStation(ctx, params, 'annealed') },
  { ids: ['tempered'], solver: SOLVER.tempered, create: (ctx, params) => createGlassStation(ctx, params, 'tempered') },
  { ids: ['laminated'], solver: SOLVER.laminated, create: (ctx, params) => createLaminatedStation(ctx, params) },
  bottleStation,
];

const P = [0, 0, 0], Q = [0, 0, 0, 1];
// a body's pose s seconds before the end of the step it took last (that step moved it by the velocity it has now)
function stepBack(b, s, p, q) {
  if (!b || !b.isDynamic() || b.isSleeping()) return;
  const v = b.linvel(), w = b.angvel(), h = -s / 2, [x, y, z, u] = q;
  p[0] -= v.x * s; p[1] -= v.y * s; p[2] -= v.z * s;
  q[0] = x + h * (w.x * u + w.y * z - w.z * y); q[1] = y + h * (w.y * u + w.z * x - w.x * z); q[2] = z + h * (w.z * u + w.x * y - w.y * x); q[3] = u - h * (w.x * x + w.y * y + w.z * z);
  const l = Math.hypot(q[0], q[1], q[2], q[3]); for (let k = 0; k < 4; k++) q[k] /= l;
}

export function createGlassStation(ctx, params = {}, kind) {
  const { THREE, TSL, station, lab } = ctx;
  const live = ctx.mode === 'live';
  let firstBorn = Infinity, intactShown = true;
  let view = null, meta = null, player = null, baked = null, run = null, events = [], lastMs = 0, shown = 0, dustDone = 0, frameAt = 0, frameLeft = 5, built = false, building = null, lastPoseT = NaN;
  const inst = {
    group: new THREE.Group(), duration: 2.5, fps: 4000, ballOut: null,
    pose(t) {
      if (!baked || t === lastPoseT) return;
      lastPoseT = t;
      const t0 = performance.now();
      view.uTime.value = t;
      // (only the pieces that have moved since the last pose are placed again: a resting piece, or one not there yet, is
      // left as it was, and the texture goes up only when something changed)
      const n = baked.pieces.length, tt = Math.min(Math.max(t, 0), inst.duration);
      let changed = 0;
      for (let i = 0; i < n; i++) {
        const r = player.poseIf(i, tt, P, Q);
        if (r === 1) { view.transforms.set(i, P, Q, 1); changed++; } else if (r === 0) { view.transforms.hide(i); changed++; }
      }
      if (changed) view.transforms.update();
      // (until the first piece is born the intact pane stands, the same glass, so the pane is there before the hit and
      // does not appear with it; it goes as the pieces take its place)
      const whole = tt < firstBorn;
      if (whole !== intactShown) { view.intact.scale.setScalar(whole ? 1 : 1e-6); intactShown = whole; }
      inst.lastChanged = changed;
      lastMs = performance.now() - t0;
    },
    step(dt) {
      if (!run) return;
      const t0 = performance.now(), from = run.time;
      // (a few milliseconds of each frame for the break's own work while the ball flies in; the page's frame clock)
      const now = performance.now(); if (now - frameAt > 12) { frameAt = now; frameLeft = 5; }
      // once the break is worked out, its pieces are put in the view a batch a frame (the run waits at the contact)
      let tView = 0, tRun = 0;
      if (run.ready && !built) { if (!building) building = buildView(); const tb = performance.now(); while (performance.now() - tb < Math.max(frameLeft, 4)) { if (building.next().done) { built = true; break; } } tView = performance.now() - tb; frameLeft -= tView; }
      const t1 = performance.now(); run.step(dt, Math.max(frameLeft, 0.5), !built); tRun = performance.now() - t1; frameLeft -= tRun;
      if (globalThis.__glassProbe) (globalThis.__glassProbe.frames ??= []).push({ view: +tView.toFixed(1), run: +tRun.toFixed(1), ready: run.ready, built, started: run.started, rigid: !!run.shards?.rigid, t: +run.time.toFixed(5) });
      if (run.started && built) {
        const S = run.shards, off = run.imp.t, ahead = run.ahead;
        // pieces broken off since the last step
        while (shown < S.pieces.length) { const pc = S.pieces[shown]; view.addPiece(shown, { ...pc, times: (pc.times ?? []).map(x => x + off) }); shown++; }
        for (let i = 0; i < S.pieces.length; i++) { if (S.pose(i, P, Q)) { if (ahead > 1e-9) stepBack(S.bodyOf[i], ahead, P, Q); view.transforms.set(i, P, Q, 1); } else view.transforms.hide(i); }
        view.transforms.update();
        const ev = run.events();
        if (ev.length > dustDone) { view.dust.emit(dustFrom(ev.slice(dustDone), { ballV: run.imp.v })); dustDone = ev.length; }
        inst.ballOut = run.ballOut();
      }
      view.uTime.value = run.time;
      lastMs = performance.now() - t0;
      return run.time - from;   // (less than dt where the frame's budget was too short: the page's clock goes by this)
    },
    ball(t) {
      if (live) { if (!run) return null; const tt = Math.min(t, run.time), out = run.ballOut(); return tt > out.t ? null : run.ball(tt); }
      if (!meta) return null;
      const b = meta.ball, R = b.radius;
      if (t > meta.ballOut.t) return null;
      if (t < b.tImp) { const [x0, y0, z0] = meta.ballIn.p, [vx, vy, vz] = meta.ballIn.v; return { p: [x0 + vx * t, y0 + vy * t - 4.905 * t * t, z0 + vz * t], v: [vx, vy - 9.81 * t, vz] }; }
      const tau = t - b.tImp, v = b.vAfter; return { p: [b.pImp[0] + v[0] * tau, b.pImp[1] + v[1] * tau - 4.905 * tau * tau, b.pImp[2] + v[2] * tau], v: [v[0], v[1] - 9.81 * tau, v[2]], r: R };
    },
    events(t0, t1) { const lo = Math.min(t0, t1), hi = Math.max(t0, t1); return (baked ? meta.events : run ? run.events() : []).filter(e => e.t >= lo && e.t < hi); },
    async warm(renderer, camera) {
      await loadGlassEnvironment(ctx);   // (the lab's photographed studio, for the glass, before its view is made)
      if (!live && !baked) {
        // (a rigid-body bake keeps frames; an exact one, segments)
        const m0 = await (await fetch(ctx.dataUrl + 'meta.json')).json();
        // (a tempered pane's dicing is its own whatever strikes it: made now, under the loading bar, a live shot only
        // times its front)
        if (kind === 'tempered') { const pn = paneOf(station); temperedFracture({ width: pn.width, height: pn.height, thickness: pn.thickness, impact: [0, 0], surface: 100e6, seed: 1 }); }
        if (m0.rigid) { baked = await loadRigid(ctx.dataUrl, m0); player = baked.player; }
        else { baked = await loadBaked(ctx.dataUrl); player = shardPlayer(baked.pieces, baked.segments); }
        meta = baked.meta; inst.duration = meta.duration; inst.fps = meta.fps; inst.ballOut = meta.ballOut;
        view = createGlassView(ctx, { pane: meta.pane, pieces: baked.pieces, lines: baked.lines, impact: meta.impactLocal ?? meta.pane.impact });
        firstBorn = Math.min(...baked.pieces.map(pc => pc.born));
        view.dust.emit(dustFrom(meta.events, { ballV: meta.ball.vImp }));
        inst.group.add(view.group);
        inst.pose(0);
      }
      view?.useProbes();   // (the page warms its stations again once its probes are captured)
      await renderer.compileAsync(inst.group, camera, ctx.scene);
    },
    stats() { return { ms: lastMs, pieces: baked ? baked.pieces.length : run?.shards?.pieces.length ?? 0, particles: view?.dust ? 6000 : 0, triangles: view?.triangles ?? 0 }; },
    dispose() { inst.group.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); view?.transforms.texture.dispose(); },
  };
  if (live) {
    run = createRun(station, lab, params.ballIn, { kind, seed: (Math.random() * 1e6) | 0, rapier: kind === 'annealed' ? () => RAPIER : null });
    // before the shot's pieces exist: the intact pane, with room for the pieces it will break into
    view = createGlassView(ctx, { pane: run.pane, pieces: [], lines: null, capacity: kind === 'tempered' ? 11000 : 1500, vertices: kind === 'tempered' ? 720000 : 260000, impact: [run.imp.u, run.imp.vv] });
    inst.group.add(view.group);
    inst.ballOut = run.ballOut();
  }
  // the shot's pieces into the view (into the room kept for them), a batch at a time, then its cracks; the intact pane goes
  // once they are all in
  function* buildView() {
    const off = run.imp.t, S = run.shards, n = S.pieces.length, batch = 40;
    for (let i = 0; i < n; i++) {
      const pc = S.pieces[i];
      view.addPiece(i, { ...pc, times: (pc.times ?? []).map(x => x + off) }); view.rest(i, pc);
      if (i % batch === batch - 1) yield;
    }
    shown = n; view.transforms.update(); yield;
    // the cracks, a chunk at a time: the first through the view (its compiled materials), the rest as meshes of their own
    // sharing those materials (nothing to compile mid-shot)
    const L = run.lines.map(l => ({ ...l, release: l.release + off, pts: l.pts.map((x, k) => (k % 3 === 2 ? x + off : x)) })), chunk = L.length > 2000 ? 1500 : 30;
    view.setLines(L.slice(0, chunk)); yield;
    const faces = view.group.getObjectByName('glass-cracks'), hair = view.group.getObjectByName('glass-hairlines'), pane = run.pane, dice = L.length > 2000;
    for (let a = chunk; a < L.length; a += chunk) {
      const part = L.slice(a, a + chunk), F = pane.frame, h = pane.thickness;
      const c = crackFaces(THREE, part, { frame: F, thickness: h, time: view.uTime, brightness: dice ? 0.8 : 1.1, env: view.env, origin: view.uImpact }), l = crackLines(THREE, part, { frame: F, thickness: h, time: view.uTime, brightness: dice ? 0.5 : 0.8, env: view.env });
      c.material.dispose(); l.material.dispose(); c.material = faces.material; l.material = hair.material;
      c.name = 'glass-cracks-more'; l.name = 'glass-hairlines-more'; view.group.add(c, l);
      yield;
    }
    view.hideIntact();
  }
  return inst;
}
