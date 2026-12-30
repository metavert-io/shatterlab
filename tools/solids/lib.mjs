// SOLIDS' bakes: one station's target as an MPM solid (daedala/solvers/mpm-solid) struck by the ball, recorded at a high
// simulated frame rate, its fragments meshed (daedala/solvers/mpm-fragments) and, once they have flown apart, handed to
// rigid bodies (Rapier, daedala/solvers/rigid) to fall and settle. Written to web/public/data/solids/<station>/ (format 5):
//   meta.json        { station, solver, material, look, fps, fpsRigid, frames, framesRigid, duration, tContact, tHandoff,
//                      ballIn, ballOut, events, pieces, vertexCount, triangleCount, spinScale, bending, restFrom, checks, ... }
//   mesh_rest  f32x3  each vertex in the rest shape (world; the bending pieces' vertices first), mesh_nrm i8x4 its rest
//                     normal and (w) how much it is a fracture face, mesh_piece u16, mesh_index u32x3
//   xf         i16x12 [frame][piece] its centre (in its own box, xf_box), shown (0 or 32767), rotation (x, y, z, w /32767,
//                     each frame on the same side as the one before), spin (world angular velocity, x meta.spinScale/32767;
//                     the rigid phase's), 0: the MPM frames, then the rigid phase's; x = c + R (X - X0 + r) for a vertex at
//                     rest X, X0 its piece's rest centre (piece_rest f32x3, the mean of its vertices); xf_box f32 [piece] min3
//                     max3; from meta.restFrom[piece] on the piece is at rest (every later frame within 1.2 mm of where it
//                     ends) and is held there. web/src/solids/xf.js reads it (and format 3, which kept the world origin's
//                     place t = c - R X0: between frames that swung pieces metres off their path)
//   resid      i8x3   [MPM frame][bending vertex] its displacement r from its piece's rigid motion (in the piece's frame),
//                     x resid_scale[frame] (f32) / 127; after the hand-off the last frame's
//   whole_*           the target whole (rest, i8x4 normals, index) for the time before the first crack reaches a fracture
//                     face (meta.arrive.first; meta.whole.frames the stored frames that spans)
//   mesh_arrive u16   when the crack reached each vertex, microseconds after tContact (65535 never): from the bake's damage
//                     field, so a page draws each fracture face from then (meta.arrive: the counts, the front frame by frame)
//   mpm_ball, rigid_ball f32x6  [frame] the ball's position and velocity
//   dust       f32x8  broken material that flew off as chips (the heaviest, at most meta.dustCap; wood: splinters, below),
//                     sorted by the time it
//                     left: position, that time, velocity, size; dust2 f32x4: its drag time constant, when it lands, its
//                     quadratic drag length, when it is gone (within 0.5 s of landing; 0.3 s for chips under a millimetre);
//                     dust3 f32x8: its turn when thrown (a rotation vector), b/a, its spin (rad/s, until it lands), c/a
// Times are from the ball at the station's entry plane (t = 0), world coordinates, as lab.json.
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { getGpu, closeGpu } from 'daedala';
import { createSolidMPM, fillSolid, weibullField, grainField, particleTotals, hertzTime, ROW } from 'daedala/solvers/mpm-solid';
import { SOLIDS } from 'daedala/solvers/mpm-solid-materials';
import { fragments, skinVertices, pieceMotion, polar } from 'daedala/solvers/mpm-fragments';
import { createRigidWorld } from 'daedala/solvers/rigid';
import { lineStands, partCollider, lineHulls, firstHit as pathHit } from './stand-colliders.mjs';
import { ROOT } from '../daedala-dir.mjs';
import { lab, stationById, fly } from '../../web/src/shared/lab.js';

export const SOLVER = 'elastoplastic MPM with phase-field damage (CD-MPM, AnisoMPM), then rigid bodies';
// the rigid phase's units to the metre (chosen; see the rigid phase)
const RIGID_SCALE = 100;
const R4 = ROW * 4;

export function args() {
  const a = process.argv.slice(2), o = {};
  for (let i = 0; i < a.length; i++) if (a[i].startsWith('--')) { const k = a[i].slice(2); o[k] = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true; }
  return o;
}

// the ball at the entry plane: the chain's (web/public/data/gauntlet/ball-in/<id>.json) or the layout's nominal speed
// (a single shot: shotSpeed, the cannon re-fired at this station alone; else the chain's ball, else the nominal one)
export function ballInFor(st, file, shotSpeed) {
  if (file) return JSON.parse(readFileSync(file, 'utf8'));
  if (shotSpeed) { const a = lab.cannon.aim, dxp = st.window.entry - st.impact[0]; return { t: 0, p: [st.window.entry, st.impact[1] + a[1] / a[0] * dxp, st.impact[2]], v: a.map(c => c * shotSpeed), shot: true }; }
  const f = ROOT + `web/public/data/gauntlet/ball-in/${st.id}.json`;
  if (existsSync(f)) return JSON.parse(readFileSync(f, 'utf8'));
  // nominal: on the line through the impact point along the cannon's aim, at the entry plane
  const a = lab.cannon.aim, s = st.nominal.speedIn, dxp = st.window.entry - st.impact[0];
  return { t: 0, p: [st.window.entry, st.impact[1] + a[1] / a[0] * dxp, st.impact[2]], v: a.map(c => c * s), nominal: true };
}

let Rapier = null;
async function rapier() { if (!Rapier) { const m = await import('@dimforge/rapier3d-simd-compat'); Rapier = m.default ?? m; await Rapier.init(); } return Rapier; }

// spec: { id, material, dx, inside(x, y, z) and sdf(x, y, z) in the target's frame (about the station centre, metres),
//   box: { min, max } to fill, grain (grainField options, in the same frame), supports: [{ centre, half }] (target frame,
//   static), held: [{ centre, half }] (target frame: clamps that grip it), tMPM (s of MPM after contact), fps, tRigid, fpsRigid,
//   margin (domain round the target, m), seed, jitter }
export async function bake(spec) {
  const A = args(), st = stationById(spec.id), C = st.centre;
  // (SOLIDS_OUT: written there instead, for a probe bake that must not replace the page's)
  const out = (process.env.SOLIDS_OUT ? process.env.SOLIDS_OUT.replace(/\/?$/, '/') : ROOT + 'web/public/data/solids/') + `${st.id}/`;
  const scratch = (process.env.SOLIDS_SCRATCH ?? ROOT + 'local/solids-bake/') + st.id + '/';
  mkdirSync(out, { recursive: true }); rmSync(scratch, { recursive: true, force: true }); mkdirSync(scratch, { recursive: true });
  const ballIn = ballInFor(st, A['ball-in'], A.speed ? +A.speed : spec.shotSpeed);
  const mat = SOLIDS[spec.material], dx = +(A.dx ?? spec.dx), sp = dx / 2, R = lab.ball.diameter / 2, MB = lab.ball.mass;
  const T0 = performance.now(), log = (...m) => console.log(`[${st.id}] ${((performance.now() - T0) / 1000).toFixed(1)}s`, ...m);
  // ---- the target's particles (target frame)
  const f = fillSolid({ min: spec.box.min, max: spec.box.max, spacing: sp, inside: spec.inside, mat: 0, jitter: spec.jitter ?? 0.3, seed: spec.seed ?? 1 });
  const n = f.mat.length;
  const grain = spec.grain ? grainField(f.pos, spec.grain) : null;
  const strength = weibullField(f.pos, mat.weibull ?? 0, mat.grain ?? 0, (spec.seed ?? 1) * 7 + 3);
  // ---- the ball: from the entry plane (world) to just before it touches (straight free flight, lab.js's drag and gravity)
  const front = C[0] + spec.box.min[0] - R - 0.25 * dx;
  const fl = fly(ballIn.p, ballIn.v, q => q[0] >= front);
  const tContact = fl.t, pB = fl.p.map((x, c) => x - C[c]), vB = fl.v;
  // ---- the domain: round the target and where the ball goes in the MPM phase
  const tMPM = +(A.t ?? spec.tMPM), fps = +(A.fps ?? spec.fps ?? 20000);
  // (the stored frames: at spec.fpsEarly over the first spec.tEarly after contact (the wood: while its end dents and its
  // crater erodes, finer than the tour's slow motion shows a frame), then at spec.fps; after[k], frame k's time after contact)
  const fpsE = +(A['fps-early'] ?? spec.fpsEarly ?? fps), kE = Math.round(Math.min(tMPM, +(A['t-early'] ?? spec.tEarly ?? 0)) * fpsE);
  const frames = kE + Math.round((tMPM - kE / fpsE) * fps) + 1, after = Array.from({ length: frames }, (_, k) => (k <= kE ? k / fpsE : kE / fpsE + (k - kE) / fps));
  const hOf = k => (k > 0 ? after[k] - after[k - 1] : 1 / fpsE);
  const mg = spec.margin ?? 0.03, reach = Math.hypot(...vB) * tMPM + 2 * R;
  const lo = [Math.min(spec.box.min[0], pB[0] - R) - mg, spec.box.min[1] - mg, spec.box.min[2] - mg];
  const hi = [spec.box.max[0] + Math.min(reach, spec.reach ?? 0.12) + mg, spec.box.max[1] + mg, spec.box.max[2] + mg];
  const origin = lo.map(v => v - 3 * dx), grid = lo.map((v, c) => Math.ceil((hi[c] - v) / dx) + 7);
  const { renderer } = await getGpu();
  const erodeOpen = A['erode-open'] !== undefined ? +A['erode-open'] : spec.erodeOpen;
  const solver = createSolidMPM(renderer, { particles: n, grid, dx, origin, materials: [spec.material], gravity: lab.air.g, ...(erodeOpen !== undefined ? { erodeOpen } : {}) });
  // (a brittle target's contact with the ball rises over a quarter of Hertz's contact time, not in one substep: chosen; wood
  // and clay are soft enough that the grid resolves their contact)
  const compliance = mat.kind === 'brittle' || mat.kind === 'viscoplastic' && spec.material === 'ice' ? hertzTime({ m: MB, R, E1: lab.ball.E, nu1: lab.ball.nu, E2: mat.E, nu2: mat.nu, v: Math.hypot(...vB) }) / 4 : 0;
  const colliders = () => [
    { kind: 'capsule', p0: process.env.NOBALL ? [pB[0] - 0.5, pB[1], pB[2]] : pB, radius: R, velocity: process.env.NOBALL ? [0, 0, 0] : vB, mass: MB, friction: 0.15, gravity: !process.env.NOBALL, compliance },
    ...(spec.supports ?? []).map(s => ({ kind: 'box', centre: s.centre, halfExtents: s.half, friction: 0.5 })),
    ...(spec.held ?? []).map(s => ({ kind: 'box', centre: s.centre, halfExtents: s.half, sticky: true })),
  ];
  const init = () => { solver.setParticles({ pos: f.pos, mat: f.mat, grain: grain?.grain, strength }); solver.setColliders(colliders()); };
  init();
  const dt = solver.dtMax(0.3, Math.hypot(...vB)), per = Math.ceil(1 / fps / dt);
  log(`${spec.material}: ${n} particles, grid ${grid.join('x')} (${(grid[0] * grid[1] * grid[2] / 1e6).toFixed(2)}M nodes), dx ${dx * 1000} mm, dt ${(dt * 1e9).toFixed(0)} ns, ${per} substeps a frame, ${frames} frames at ${kE ? `${fpsE} fps to ${(after[kE] * 1e3).toFixed(2)} ms, then ` : ''}${fps} fps`);
  // ---- the MPM run: every frame's positions, F and damage spilled to the scratch disk
  const ballTrack = [], frameTimes = [], events = [], openings = [], tot0 = { p: vB.map(x => x * MB), ke: 0.5 * MB * vB.reduce((s, x) => s + x * x, 0) };
  let lastDamaged = 0, last = null, firstHit = null, substeps = 0; const dustBorn = new Float32Array(n).fill(-1), goneT = new Float64Array(n).fill(-1);
  // (when each particle broke: its damage past 0.5, fragments' broken (wood: its matrix's or its fibres', whichever first),
  // placed between the two reads it passed it in by its damage at each; one eroded away, when it went (goneT, dustBorn: the
  // read it was first seen gone in). spec.timeRate: read that often between the stored frames too (the wood: every 10 us
  // through its whole MPM run), so each particle's break and erosion are timed to it, not to the stored frame)
  const tBreak = new Float64Array(n).fill(Infinity), dPrev = new Float32Array(n), woodBake = mat.kind === 'wood', tRate = +(spec.timeRate ?? 0);
  let cx = 0, cy = 0, cz = 0, nNew = 0;
  const stamp = (buf, t, h, first) => {
    for (let i = 0; i < n; i++) {
      const b = i * R4, fl = buf[b + 3], dB = woodBake ? Math.max(buf[b + 7], buf[b + 38]) : buf[b + 7];
      if (tBreak[i] === Infinity && (dB >= 0.5 || fl > 99.5 || fl < 0)) tBreak[i] = first || dB < 0.5 ? t : t - (1 - Math.min(1, Math.max(0, (0.5 - dPrev[i]) / Math.max(dB - dPrev[i], 1e-9)))) * h;
      dPrev[i] = dB;
      if (fl > 99.5 && dustBorn[i] < 0) { dustBorn[i] = t; cx += buf[b]; cy += buf[b + 1]; cz += buf[b + 2]; nNew++; }
      if (goneT[i] < 0 && (fl > 99.5 || fl < 0)) goneT[i] = t;
    }
  };
  const tSim0 = performance.now();
  for (let k = 0; k < frames; k++) {
    let hRead = hOf(k);
    if (k > 0) {
      // (between stored frames, the timing reads: the interval in m equal steps, each read but the last only for the times)
      const h = hOf(k), m = tRate > 0 ? Math.max(1, Math.round(h * tRate)) : 1, ps = Math.ceil(h / m / dt);
      for (let j = 1; j < m; j++) { solver.step(h / m, ps); substeps += ps; stamp(await solver.read(), tContact + after[k - 1] + j * h / m, h / m, false); }
      solver.step(h / m, ps); substeps += ps; hRead = h / m;
    }
    const buf = await solver.read(), cols = await solver.readColliders(), ball = cols[0];
    const t = tContact + after[k]; frameTimes.push(t);
    ballTrack.push(...ball.p0.map((x, c) => x + C[c]), ...ball.velocity);
    stamp(buf, t, hRead, k === 0);
    // compact: position, H (F - I), damage, material flag
    const cmp = new Float32Array(n * 14);
    let damaged = 0, open = 0;
    for (let i = 0; i < n; i++) {
      const b = i * R4; cmp.set(buf.subarray(b, b + 3), i * 14); cmp.set(buf.subarray(b + 20, b + 23), i * 14 + 3); cmp.set(buf.subarray(b + 24, b + 27), i * 14 + 6); cmp.set(buf.subarray(b + 28, b + 31), i * 14 + 9);
      cmp[i * 14 + 12] = buf[b + 7]; cmp[i * 14 + 13] = buf[b + 3];
      if (buf[b + 7] > 0.5) {
        damaged++;
        // (how far the crack band has opened here: (J - 1) times a particle's width)
        if (buf[b + 3] > 0.5 && buf[b + 3] < 50) {
          const a0 = 1 + buf[b + 20], a1 = buf[b + 21], a2 = buf[b + 22], b0 = buf[b + 24], b1 = 1 + buf[b + 25], b2 = buf[b + 26], c0 = buf[b + 28], c1 = buf[b + 29], c2 = 1 + buf[b + 30];
          const J = a0 * (b1 * c2 - b2 * c1) - b0 * (a1 * c2 - a2 * c1) + c0 * (a1 * b2 - a2 * b1);
          open = Math.max(open, (J - 1) * sp);
        }
      }
    }
    writeFileSync(scratch + `f${k}.f32`, Buffer.from(cmp.buffer));
    openings.push(nNew > 0 ? 1 : open);
    if (!firstHit && Math.abs(ball.impulse[0]) + Math.abs(ball.impulse[1]) > 1e-4) { firstHit = t; events.push({ t, kind: 'hit', p: ball.p0.map((x, c) => +(x + C[c] + (c === 0 ? R : 0)).toFixed(4)), speed: +Math.hypot(...vB).toFixed(2), energy: +tot0.ke.toFixed(1), material: spec.material }); }
    if (damaged - lastDamaged > Math.max(20, n * 0.002)) {
      // (where it broke this frame: the centroid of what turned to dust, or the ball)
      const p = nNew ? [cx / nNew, cy / nNew, cz / nNew] : ball.p0;
      events.push({ t: +t.toFixed(6), kind: 'crack', p: p.map((x, c) => +(x + C[c]).toFixed(4)), speed: 0, energy: 0, mass: +((damaged - lastDamaged) * mat.rho * solver.Vp).toFixed(5), size: +(Math.cbrt((damaged - lastDamaged) * solver.Vp)).toFixed(4), count: damaged - lastDamaged, material: spec.material });
      lastDamaged = damaged;
    }
    if (k === frames - 1) last = { buf, cols };
    cx = cy = cz = 0; nNew = 0;
  }
  const simMs = performance.now() - tSim0;
  log(`MPM ${(simMs / 1000).toFixed(1)} s for ${(tMPM * 1e3).toFixed(2)} ms: ${(simMs / substeps).toFixed(3)} ms a substep`);
  // ---- the pieces, from the last frame's damage and how far apart the particles have pulled
  const dmg = new Float32Array(n), cur = new Float32Array(n * 3), wood = mat.kind === 'wood', fib = wood ? new Float32Array(n) : null, gone = new Uint8Array(n);
  for (let i = 0; i < n; i++) { const b = i * R4; dmg[i] = last.buf[b + 7]; cur.set(last.buf.subarray(b, b + 3), i * 3); if (wood) fib[i] = last.buf[b + 38]; gone[i] = last.buf[b + 3] > 99.5 || last.buf[b + 3] < 0 ? 1 : 0; }
  // (spec.erodeLayers, the wood: what eroded is drawn where it was until it went, the crater deepening as it erodes, not cut
  // out of the pieces from the first frame on. Each region of eroded material (erodedChunks, below) is cut into chunks that
  // eroded at about one time, dust pieces of their own, none taken into a fragment's crack band; each of their vertices
  // carries when its particles went (mesh_gone), and the page stops drawing it then)
  const layers = spec.erodeLayers ? erodedChunks(f.pos, f.lattice, goneT, tContact) : null;
  const F = fragments({ rest: f.pos, lattice: f.lattice, damage: dmg, current: cur, sdf: spec.sdf, minCells: spec.minCells ?? 6, dustPieces: true, fibre: fib, grain: grain?.grain, gone, ...(layers ? { erodedLayer: layers } : {}) });
  const M = F.mesh, V = M.position.length / 3, T = M.index.length / 3;
  const SP = F.solidCount;
  // the target whole, for the frames before the first crack reaches a fracture face (it rings, but shows no line where it
  // will break); kWhole, the frame a crack has first opened 0.1 mm, kept in meta.whole.openFrame
  const kOpen = openings.findIndex(o => o > 1e-4), kWhole = kOpen < 0 ? frames - 1 : kOpen;
  const Wf = fragments({ rest: f.pos, lattice: f.lattice, damage: new Float32Array(n), sdf: spec.sdf, minCells: 1 });
  const WM = { ...Wf.mesh, rest: f.pos }, WV = WM.position.length / 3;
  log(`${SP} pieces and ${F.pieces.length - SP} crumbling regions (largest ${F.pieces.slice(0, 6).map(p => p.cells).join(', ')} cells), ${F.grit.length} grit, ${F.dust} dust; mesh ${V} vertices, ${T} triangles`);
  // ---- when the crack reached each vertex (mesh_arrive): the first break (tBreak) among the particles within 1.5 cells of
  // it at rest, else within 2.5, so a page draws each fracture face from the moment the bake's crack runs past it, not the
  // whole pattern at once. A fracture face with no broken particle beside it parted without damage (fragments' separate:
  // two particles pulled 25 % apart): it is reached when its own particle and the nearest of another piece first stood that
  // far apart (sepPairs, timed over the frames below); one with neither, when its piece's first crack reached it
  const Lt = f.lattice, [lx, ly, lz] = Lt.n, own = new Int32Array(lx * ly * lz).fill(-1);
  const cellOf = (x, c) => Math.floor((x - Lt.min[c]) / Lt.spacing);
  for (let i = 0; i < n; i++) own[cellOf(f.pos[i * 3], 0) + lx * (cellOf(f.pos[i * 3 + 1], 1) + ly * cellOf(f.pos[i * 3 + 2], 2))] = i;
  const arrive = new Float64Array(V).fill(Infinity), sepPairs = [];
  for (let v = 0; v < V; v++) {
    const X = M.position[v * 3], Y = M.position[v * 3 + 1], Z = M.position[v * 3 + 2], a0 = cellOf(X, 0), b0 = cellOf(Y, 1), c0 = cellOf(Z, 2);
    let t15 = Infinity, t25 = Infinity, other = -1, dOther = Infinity;
    for (let dc = -3; dc <= 3; dc++) for (let db = -3; db <= 3; db++) for (let da = -3; da <= 3; da++) {
      const a = a0 + da, b = b0 + db, c = c0 + dc; if (a < 0 || b < 0 || c < 0 || a >= lx || b >= ly || c >= lz) continue;
      const p = own[a + lx * (b + ly * c)]; if (p < 0) continue;
      const d = Math.hypot(f.pos[p * 3] - X, f.pos[p * 3 + 1] - Y, f.pos[p * 3 + 2] - Z); if (d > 2.5 * sp) continue;
      if (tBreak[p] < Infinity) { if (d <= 1.5 * sp) t15 = Math.min(t15, tBreak[p]); t25 = Math.min(t25, tBreak[p]); }
      else if (M.crack[v] > 0 && F.label[p] !== M.piece[v] && d < dOther) { dOther = d; other = p; }
    }
    arrive[v] = t15 < Infinity ? t15 : t25;
    if (arrive[v] === Infinity && M.crack[v] > 0 && other >= 0) sepPairs.push([v, M.skin[v * 4], other, 0]);
  }
  // ---- every frame's vertex positions (skinned to the particles); each piece's rigid motion fitted to its vertices, and
  // what bends (wood, clay) kept as each vertex's own displacement from it
  const mesh = { ...M, rest: f.pos };
  const pos = []; const fake = new Float32Array(n * R4);
  const Xw = Float32Array.from(M.position.map((x, j) => x + C[j % 3]));   // rest, world
  for (let k = 0; k < frames; k++) {
    const cmp = new Float32Array(readFileSync(scratch + `f${k}.f32`).buffer.slice(0));
    // (the pairs that part without damage: when they first stand 25 % further apart than at rest, between frames by how far)
    for (const sp4 of sepPairs) {
      const [v, p, q, prev] = sp4; if (arrive[v] < Infinity) continue;
      const d0 = Math.hypot(f.pos[p * 3] - f.pos[q * 3], f.pos[p * 3 + 1] - f.pos[q * 3 + 1], f.pos[p * 3 + 2] - f.pos[q * 3 + 2]);
      const s = Math.hypot(cmp[p * 14] - cmp[q * 14], cmp[p * 14 + 1] - cmp[q * 14 + 1], cmp[p * 14 + 2] - cmp[q * 14 + 2]) / d0 - 1;
      if (s > 0.25) arrive[v] = k === 0 ? frameTimes[0] : frameTimes[k] - (1 - Math.min(1, Math.max(0, (0.25 - prev) / Math.max(s - prev, 1e-9)))) * hOf(k);
      sp4[3] = s;
    }
    for (let i = 0; i < n; i++) { const b = i * R4; fake.set(cmp.subarray(i * 14, i * 14 + 3), b); fake.set(cmp.subarray(i * 14 + 3, i * 14 + 6), b + 20); fake.set(cmp.subarray(i * 14 + 6, i * 14 + 9), b + 24); fake.set(cmp.subarray(i * 14 + 9, i * 14 + 12), b + 28); fake[b + 3] = cmp[i * 14 + 13]; }
    const x = skinVertices(mesh, fake);
    for (let v = 0; v < V; v++) for (let c = 0; c < 3; c++) x[v * 3 + c] += C[c];
    pos.push(x);
  }
  // (a fracture face reached neither way: when its piece's first one was; the target whole is drawn until the first is
  // reached, the stored frame before it, and its pieces from then on, each face as its crack comes)
  const pieceFirst = new Float64Array(F.pieces.length).fill(Infinity);
  for (let v = 0; v < V; v++) if (M.crack[v] > 0) pieceFirst[M.piece[v]] = Math.min(pieceFirst[M.piece[v]], arrive[v]);
  let byDamage = 0, byParting = sepPairs.filter(([v]) => arrive[v] < Infinity).length, byPiece = 0, unreached = 0, firstArrive = Infinity;
  for (let v = 0; v < V; v++) {
    if (!(M.crack[v] > 0)) continue;
    if (arrive[v] === Infinity) { arrive[v] = pieceFirst[M.piece[v]]; if (arrive[v] < Infinity) byPiece++; else unreached++; } else byDamage++;
    firstArrive = Math.min(firstArrive, arrive[v]);
  }
  byDamage -= byParting;
  const kArrive = firstArrive === Infinity ? frames - 1 : Math.max(0, after.findLastIndex(a => a <= firstArrive - tContact + 1e-9));
  // (how far from the hit the reached fracture faces stand at each stored frame: the crack's front, for meta.arrive)
  const hitAt = firstHit ? events.find(e => e.kind === 'hit').p.map((x, c) => x - C[c]) : pB.map((x, c) => x + (c === 0 ? R : 0));
  const crackFront = frameTimes.map(t => { let r = 0; for (let v = 0; v < V; v++) if (M.crack[v] > 0 && arrive[v] <= t) r = Math.max(r, Math.hypot(M.position[v * 3] - hitAt[0], M.position[v * 3 + 1] - hitAt[1], M.position[v * 3 + 2] - hitAt[2])); return +(r * 1000).toFixed(1); });
  log(`fracture faces reached from ${((firstArrive - tContact) * 1e3).toFixed(3)} ms after contact (drawn whole until frame ${kArrive}): ${byDamage} vertices by the damage, ${byParting} by parting, ${byPiece} by their piece's first, ${unreached} never; front (mm from the hit) ${crackFront.slice(0, 12).join(' ')}`);
  const P = F.pieces.length, vertsOf = Array.from({ length: P }, () => []);
  for (let v = 0; v < V; v++) vertsOf[M.piece[v]].push(v);
  // fits[k][p] = { q, t, rms, max }: rest (world) -> frame k (world)
  // (erodeLayers: a chunk of eroded material is drawn until its particles went, each vertex until those it is skinned to
  // had (their mean by its weights; mesh_gone), and moves as what of it is left: fitted each frame to its vertices still drawn)
  const chunkOf = F.pieces.map((pc, p) => (layers && p >= SP && pc.particles.length && layers[pc.particles[0]] >= 0 ? layers[pc.particles[0]] : -1));
  const vGone = new Float64Array(V).fill(Infinity);
  if (layers) for (let v = 0; v < V; v++) {
    if (chunkOf[M.piece[v]] < 0) continue;
    let tw = 0, ws = 0; for (let j = 0; j < 4; j++) { const p2 = M.skin[v * 4 + j], w2 = M.weight[v * 4 + j]; if (p2 < 0 || !(w2 > 0) || goneT[p2] < 0) continue; tw += w2 * goneT[p2]; ws += w2; }
    vGone[v] = ws > 0 ? tw / ws : Infinity;
  }
  const fits = pos.map((x, k) => vertsOf.map((vs, p) => {
    if (chunkOf[p] < 0) return fitVerts(vs, Xw, x);
    const left = vs.filter(v => vGone[v] > frameTimes[k]);
    return left.length >= 4 ? fitVerts(left, Xw, x) : null;
  }));
  for (let p = SP; p < P; p++) if (chunkOf[p] >= 0) for (let k = 0; k < frames; k++) if (!fits[k][p]) fits[k][p] = k > 0 ? fits[k - 1][p] : fitVerts(vertsOf[p], Xw, pos[0]);
  const deforming = vertsOf.map((vs, p) => p < SP && vs.length > 0 && fits.some(fk => fk[p].max > (spec.bendTol ?? (mat.kind === 'wood' || mat.kind === 'ductile' ? 4e-4 : 2e-3))));
  // (crumbling regions shown until they have spread by a third of a particle's spacing, then gone: their dust flies on)
  // (an eroded layer (spec.erodeLayers): from the frame it was first seen gone, its own particles' time, and held where it
  // was then, so its box keeps to where it was drawn)
  // (a chunk: shown until the frame after its last vertex went, by when the page has stopped drawing all of it)
  const goneAt = vertsOf.map((vs, p) => {
    if (p < SP) return Infinity;
    if (chunkOf[p] >= 0) { const tl = Math.max(...vs.map(v => vGone[v])), k = frameTimes.findIndex(t => t > tl); return k < 0 ? frames : Math.min(frames, k + 1); }
    const k = fits.findIndex(fk => fk[p].rms > sp / 3); return k < 0 ? frames : k;
  });
  // vertices of bending pieces first, so their displacements are one range of the buffer
  const vorder = []; for (let v = 0; v < V; v++) if (deforming[M.piece[v]]) vorder.push(v);
  const defCount = vorder.length; for (let v = 0; v < V; v++) if (!deforming[M.piece[v]]) vorder.push(v);
  const newOf = new Uint32Array(V); vorder.forEach((v, j) => { newOf[v] = j; });
  const resid = new Int8Array(frames * defCount * 3), residScale = new Float32Array(frames);
  pos.forEach((x, k) => {
    let mx = 1e-9; const r = new Float32Array(defCount * 3);
    for (let j = 0; j < defCount; j++) {
      const v = vorder[j], ft = fits[k][M.piece[v]], X = [Xw[v * 3], Xw[v * 3 + 1], Xw[v * 3 + 2]], RX = qrot(ft.q, X);
      const d = qrot(qconj(ft.q), [x[v * 3] - RX[0] - ft.t[0], x[v * 3 + 1] - RX[1] - ft.t[1], x[v * 3 + 2] - RX[2] - ft.t[2]]);
      r.set(d, j * 3); mx = Math.max(mx, Math.abs(d[0]), Math.abs(d[1]), Math.abs(d[2]));
    }
    residScale[k] = mx; for (let j = 0; j < defCount * 3; j++) resid[k * defCount * 3 + j] = Math.round(r[j] / mx * 127);
  });
  // ---- the hand-off: each piece a rigid body moving as its particles were, the ball too; dust flies on its own
  const lastX = pos[frames - 1], tH = frameTimes[frames - 1];
  const RP = await rapier();
  // (the rigid world runs S units to the metre: Rapier's contacts are made for shapes about a unit across, and at one unit
  // to the metre splinters of a few millimetres went through a stand's foot and the rail, their contacts left stale for
  // steps at a time: one 0.05 g oak splinter dropped 5 mm onto a block sank 9.9 mm into it in 0.4 s; at 10 units to the
  // metre 0.11 mm, at 100 0.06 mm. Every length, speed and the
  // gravity are scaled by S, densities by S^-3 so masses stay what they are; the tolerances are set as fractions of the
  // length unit, S, so they are what they were in metres)
  // (8,000 steps a second and 32 solver iterations, chosen. A piece landing on a corner or turning is stopped over several
  // steps, each taking about half of its speed into the surface away, so it goes in by its speed over a few steps: a
  // 1.5 x 11.4 x 1.5 mm splinter landing at 5.2 m/s on a corner went 1.34 mm into the floor at 8 iterations, 1.16 at 16,
  // 0.40 at 32 (0.30 at 32,000 steps a second and 8); Rapier's contact stiffness setting changed nothing, and a contact
  // skin made the bakes worse. At 2,000 steps and Rapier's 4 iterations 13 of the oak's splinters went 1-3 mm into the rail
  // and the floor for a frame. The rigid phase takes 610 s for the pine, 50 at 8 iterations with its board as hulls, and
  // 5,319 s for the oak)
  const S = RIGID_SCALE, rRate = +(A['rigid-rate'] ?? spec.rigidRate ?? 8000);
  const world = createRigidWorld(RP, { gravity: lab.air.g * S, size: S, maxSpeed: 150 * S, dt: 1 / rRate, friction: 0.6, restitution: 0.15, angularDamping: 0.2, linearDamping: 0.02 });
  world.world.integrationParameters.numSolverIterations = +(A['rigid-iter'] ?? spec.rigidIter ?? 32);
  // (a resting contact may sink a quarter of a millimetre before Rapier pushes it apart, not its default millimetre: chosen,
  // under a pixel of the closest shot; tools/solids/hold-check.mjs allows 1 mm)
  world.world.integrationParameters.normalizedAllowedLinearError = 2.5e-4;
  // statics: the lab floor, and the stands as the page draws them (tools/solids/stand-colliders.mjs: every part of PROPS's
  // stands, this station's and the others' down the line, each its drawn convex hull; the rail under them). Before, the
  // target's supports and clamps were boxes: a clamp a solid box round the end it grips, which pushed the gripped piece out,
  // and nothing where the vise's block and the stands' bars are drawn, so the oak board sank through its block to the floor.
  // (solids, not triangle shells, so a small fast piece cannot pass through a face: the floor a metre thick and 100 m
  // across (pieces fly several metres down the line in the rigid phase; a floor 3 m round the station let them fall off its
  // end), every piece and the ball with continuous collision detection.) The ball meets only this station's stand and the
  // rail: down the line it goes on to the next station's bake (Rapier's collision groups: own 1, others 2, pieces 4, ball 8)
  const G = (member, filter) => (member << 16) | filter, G_OWN = G(1, 0xffff), G_OTHER = G(2, 0xffff), G_PIECE = G(4, 0xffff), G_BALL = G(8, 1 | 4);
  const statics = lineStands(lab), ownPart = q => q.name.startsWith(st.id + ':') || q.name.startsWith('rail:');
  const staticDesc = [{ name: 'floor', half: [50, 0.5, 50], centre: [C[0], -0.5, C[2]] }, ...statics];
  for (const q of staticDesc) { const d = partCollider(RP, q, S); if (d) world.world.createCollider(d.setFriction(0.6).setRestitution(0.15).setCollisionGroups(q.name === 'floor' || ownPart(q) ? G_OWN : G_OTHER)); }
  const motions = F.pieces.map(p => pieceMotion(p.particles, last.buf, solver));
  const localV = new Float32Array(V * 3), pieceCom = [];
  F.pieces.forEach((p, k) => pieceCom.push(motions[k] ? motions[k].com.map((x, c) => x + C[c]) : [0, 0, 0]));
  // (each piece's vertices about its centre at the hand-off, placed as the page draws them: the rest shape by the piece's
  // fit, a bending piece's with its last frame's displacements as stored. Before, the MPM's own vertex positions, which a
  // piece drawn rigid strays from by up to its bend tolerance (2 mm for ice and clay): the ice's 120 g piece, drawn, went
  // 2.01 mm into its table while its hull sat on it)
  const Hf = fits[frames - 1], scL = defCount ? residScale[frames - 1] / 127 : 0;
  for (let v = 0; v < V; v++) {
    const k = M.piece[v], c = pieceCom[k], ft = Hf[k], j = newOf[v];
    if (!ft) { for (let e = 0; e < 3; e++) localV[v * 3 + e] = lastX[v * 3 + e] - c[e]; continue; }
    const X = [Xw[v * 3], Xw[v * 3 + 1], Xw[v * 3 + 2]];
    if (j < defCount) for (let e = 0; e < 3; e++) X[e] += resid[((frames - 1) * defCount + j) * 3 + e] * scL;
    const x = qrot(ft.q, X); for (let e = 0; e < 3; e++) localV[v * 3 + e] = x[e] + ft.t[e] - c[e];
  }
  // (a piece is rarely convex, a holed plate least of all: its body is a compound of the convex hulls of its parts, cut by
  // a grid a quarter of its size, so a ball can go through the hole it made)
  const parts = [], subPiece = [];
  for (let k = 0; k < SP; k++) {
    if (!motions[k]) continue;
    let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; const vs = [];
    for (let v = 0; v < V; v++) if (M.piece[v] === k) { vs.push(v); for (let e = 0; e < 3; e++) { lo[e] = Math.min(lo[e], localV[v * 3 + e]); hi[e] = Math.max(hi[e], localV[v * 3 + e]); } }
    if (vs.length < 8) continue;
    const ext = Math.max(...hi.map((h, e) => h - lo[e])), cs = Math.max(ext / 4, 0.012), cells = new Map();
    for (const v of vs) { const key = [0, 1, 2].map(e => Math.floor((localV[v * 3 + e] - lo[e]) / cs)).join(','); let a = cells.get(key); if (!a) cells.set(key, a = []); a.push(v); }
    // (a cell of under 8 vertices joins the nearest cell that has more, so every vertex drawn is inside the body's hulls: left
    // out, it stood outside them, and a piece resting on a stand showed its corner millimetres inside it)
    const keep = [...cells.values()].filter(l => l.length >= 8), mid = l => [0, 1, 2].map(e => l.reduce((t, v) => t + localV[v * 3 + e], 0) / l.length);
    if (keep.length) for (const l of cells.values()) if (l.length < 8) { const c0 = mid(l); let best = keep[0], bd = Infinity; for (const k2 of keep) { const c1 = mid(k2), dd = Math.hypot(c0[0] - c1[0], c0[1] - c1[1], c0[2] - c1[2]); if (dd < bd) { bd = dd; best = k2; } } best.push(...l); }
    // (each hull about the middle of its box, the collider placed there: a hull whose points stand off its collider's origin
    // sinks into what it lands on (a box's hull 13 mm off its origin, dropped 5 mm, went 1.52 mm into a slab; centred,
    // 0.05 mm); about its vertices' mean, as before, a cell with more vertices on one side stood off it by millimetres)
    for (const list of keep) {
      const c = [0, 1, 2].map(e => { let a = Infinity, b = -Infinity; for (const v of list) { const x = localV[v * 3 + e]; if (x < a) a = x; if (x > b) b = x; } return (a + b) / 2; }), pts = new Float32Array(list.length * 3);
      list.forEach((v, j) => { for (let e = 0; e < 3; e++) pts[j * 3 + e] = localV[v * 3 + e] - c[e]; });
      const { rigidThickness } = await import('daedala/solvers/rigid');
      if (rigidThickness(pts) < 1e-5) continue;
      parts.push({ local: pts.map(x => x * S), c: c.map((x, e) => (x + pieceCom[k][e]) * S), density: mat.rho / S ** 3, groups: G_PIECE }); subPiece.push(k);
    }
  }
  const idx = world.addPieces(parts, { cluster: subPiece, velocity: (c, members) => (motions[subPiece[members[0]]]?.velocity ?? [0, 0, 0]).map(x => x * S) });
  const rep = new Map(); subPiece.forEach((k, j) => { if (!rep.has(k)) rep.set(k, idx[j]); });
  const order = [...rep.keys()], bodies = world.bodies(), bodyOfPiece = new Map();
  order.forEach((k, j) => { bodyOfPiece.set(k, bodies[j]); const w = motions[k]?.angular; if (w && bodies[j]) bodies[j].setAngvel({ x: w[0], y: w[1], z: w[2] }, true); });
  for (const b of bodies) b.enableCcd(true);
  // (what a clamp grips stays gripped: a piece with any particle inside a clamp at the hand-off (the MPM's sticky box held
  // it there) is fixed where it is, as the jaws hold it, not a body that falls)
  const inHeld = (x, y, z) => (spec.held ?? []).some(h => Math.abs(x - h.centre[0]) < h.half[0] && Math.abs(y - h.centre[1]) < h.half[1] && Math.abs(z - h.centre[2]) < h.half[2]);
  const gripped = [];
  for (const k of order) {
    let inside = 0; const pc = F.pieces[k].particles;
    for (const i of pc) if (inHeld(last.buf[i * R4], last.buf[i * R4 + 1], last.buf[i * R4 + 2])) inside++;
    if (!inside) continue;
    bodyOfPiece.get(k).setBodyType(RP.RigidBodyType.Fixed, true);
    gripped.push({ piece: k, particles: pc.length, inside, speed: +Math.hypot(...(motions[k]?.velocity ?? [0, 0, 0])).toFixed(4) });
  }
  if (gripped.length) log(`gripped by the clamps: ${gripped.map(g => `piece ${g.piece} (${g.inside} of ${g.particles} particles inside, ${g.speed} m/s at the hand-off)`).join(', ')}`);
  // (a gripped piece meets the others as it is drawn: a mesh of its own triangles, its cells' hulls switched off. The hulls
  // filled the broken board's cracks and crater, and the splinters lying in them at the hand-off were pushed out sideways
  // through the board into the vise's blocks: the pine's, 0.01 g each, up to 7.9 mm into a clamp's block. It never moves,
  // so a mesh serves where a moving piece needs solids. Its vertices are merged on a grid (gripCell, 4 mm, chosen, each the
  // mean of those it stands for): at the drawn mesh's own 1.6 mm the pine's rigid phase took 1,660 s, from 102)
  const gc = +(A['grip-cell'] ?? spec.gripCell ?? 0.004);
  for (const g of gripped) {
    const body = bodyOfPiece.get(g.piece), o = body.translation(), cellOf = new Map(), rep = new Map(), sum = [], tri = [];
    for (let i = 0; i < body.numColliders(); i++) body.collider(i).setEnabled(false);
    for (let v = 0; v < V; v++) if (M.piece[v] === g.piece) {
      const x = [0, 1, 2].map(e => localV[v * 3 + e] + pieceCom[g.piece][e]), key = gc > 0 ? x.map(q => Math.floor(q / gc)).join(',') : String(v);
      let j = cellOf.get(key); if (j === undefined) { cellOf.set(key, j = sum.length / 4); sum.push(0, 0, 0, 0); }
      rep.set(v, j); for (let e = 0; e < 3; e++) sum[j * 4 + e] += x[e]; sum[j * 4 + 3]++;
    }
    const nv = sum.length / 4, vs = new Float32Array(nv * 3), oo = [o.x, o.y, o.z];
    for (let j = 0; j < nv; j++) for (let e = 0; e < 3; e++) vs[j * 3 + e] = sum[j * 4 + e] / sum[j * 4 + 3] * S - oo[e];
    for (let t = 0; t < T; t++) { const a = rep.get(M.index[t * 3]), b = rep.get(M.index[t * 3 + 1]), c = rep.get(M.index[t * 3 + 2]); if (a !== undefined && b !== undefined && c !== undefined && a !== b && b !== c && a !== c) tri.push(a, b, c); }
    const d = RP.ColliderDesc.trimesh(vs, new Uint32Array(tri));
    world.world.createCollider(d.setFriction(0.6).setRestitution(0.15).setCollisionGroups(G_PIECE), body);
    g.triangles = tri.length / 3;
  }
  if (gripped.length) log(`gripped pieces as meshes: ${gripped.map(g => `piece ${g.piece}, ${g.triangles} triangles`).join(', ')}`);
  // the ball as a body of its own: a sphere of its radius and mass (steel). (Before, an icosahedron's hull of its radius: its
  // faces 0.21 R inside the sphere drawn, so the ball rolled with the drawn sphere 5 mm into the rail, and 0.61 of its mass)
  const ballCol = last.cols[0];
  const ballIdx = world.addSphere(ballCol.p0.map((x, c) => (x + C[c]) * S), R * S, { density: MB / (4 / 3 * Math.PI * (R * S) ** 3), velocity: ballCol.velocity.map(x => x * S), groups: G_BALL, friction: 0.6, restitution: 0.15 });
  // the rigid phase, kept at 500 frames a second (played interpolated); each piece's transform composed so it places the
  // rest shape: x = R_r R0^-1 (R_H (X + r_H) + t_H - t0) + t_r, (R_H, t_H) its fit at the hand-off, (t0, R0) its body's then
  const tRigid = +(A['t-rigid'] ?? spec.tRigid ?? 1.2), fpsR = spec.fpsRigid ?? 500, framesR = Math.round(tRigid * fpsR), sub = Math.round(rRate / fpsR);
  const rball = new Float32Array(framesR * 6), rigidT = [];
  const tR0 = performance.now(); let first = null;
  for (let k = 0; k < framesR; k++) {
    if (k > 0) for (let s2 = 0; s2 < sub; s2++) world.step();
    const fr = [];
    for (let p = 0; p < P; p++) {
      if (!rep.has(p)) { fr.push(null); continue; }
      const { t, q } = world.transform(rep.get(p)), w = bodyOfPiece.get(p)?.angvel() ?? { x: 0, y: 0, z: 0 };
      fr.push({ t: [t.x / S, t.y / S, t.z / S], q: [q.x, q.y, q.z, q.w], w: [w.x, w.y, w.z] });
    }
    if (!first) first = fr;
    const H = fits[frames - 1];
    rigidT.push(fr.map((b, p) => {
      if (!b) return { ...H[p], s: 0 };
      const q0i = qconj(first[p].q), qc = qmul(b.q, qmul(q0i, H[p].q));
      const tc = qrot(b.q, qrot(q0i, [H[p].t[0] - first[p].t[0], H[p].t[1] - first[p].t[1], H[p].t[2] - first[p].t[2]])).map((x, c) => x + b.t[c]);
      return { q: qc, t: tc, s: 1, w: b.w };
    }));
    const bt = world.transform(ballIdx).t, bv = world.velocity(ballIdx);
    rball.set([bt.x / S, bt.y / S, bt.z / S, bv.x / S, bv.y / S, bv.z / S], k * 6);
  }
  const tRigidMs = performance.now() - tR0;
  // every frame's transforms, quantised: each piece's centre in its own box (int16), its rotation (int16, the shorter way
  // round from the frame before), shown or not, its spin
  const allT = [...fits.map((fk, k) => fk.map((ft, p) => ({ ...ft, s: p < SP ? 1 : k < goneAt[p] ? 1 : 0 }))), ...rigidT];
  // (each piece's rest centre, the mean of its vertices, and its farthest vertex from it)
  const X0 = new Float64Array(P * 3), nX = new Float64Array(P), farV = new Int32Array(P).fill(-1), farD = new Float64Array(P);
  for (let v = 0; v < V; v++) { const k = M.piece[v]; nX[k]++; for (let c = 0; c < 3; c++) X0[k * 3 + c] += Xw[v * 3 + c]; }
  for (let k = 0; k < P; k++) for (let c = 0; c < 3; c++) X0[k * 3 + c] /= nX[k] || 1;
  for (let v = 0; v < V; v++) { const k = M.piece[v], dd = Math.hypot(Xw[v * 3] - X0[k * 3], Xw[v * 3 + 1] - X0[k * 3 + 1], Xw[v * 3 + 2] - X0[k * 3 + 2]); if (dd > farD[k]) { farD[k] = dd; farV[k] = v; } }
  const cen = allT.map(fr => fr.map((ft, p) => { const r = qrot(ft.q, [X0[p * 3], X0[p * 3 + 1], X0[p * 3 + 2]]); return [ft.t[0] + r[0], ft.t[1] + r[1], ft.t[2] + r[2]]; }));
  const box = new Float32Array(P * 6);
  for (let p = 0; p < P; p++) {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const fr of cen) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], fr[p][c]); hi[c] = Math.max(hi[c], fr[p][c]); }
    for (let c = 0; c < 3; c++) { box[p * 6 + c] = lo[c] - 1e-4; box[p * 6 + 3 + c] = hi[c] + 1e-4; }
  }
  let spinMax = 1e-6; for (const fr of allT) for (const ft of fr) if (ft.w) for (const x of ft.w) spinMax = Math.max(spinMax, Math.abs(x));
  const xf16 = new Int16Array(allT.length * P * 12), prevQ = new Array(P).fill(null);
  allT.forEach((fr, k) => fr.forEach((ft, p) => {
    const o12 = (k * P + p) * 12, lo = box.subarray(p * 6, p * 6 + 3), hi = box.subarray(p * 6 + 3, p * 6 + 6);
    for (let c = 0; c < 3; c++) xf16[o12 + c] = Math.round((cen[k][p][c] - lo[c]) / (hi[c] - lo[c]) * 65535 - 32768);
    xf16[o12 + 3] = ft.s ? 32767 : 0;
    let q = ft.q.map(x => x / (Math.hypot(...ft.q) || 1));
    if (prevQ[p] && q.reduce((a, x, c) => a + x * prevQ[p][c], 0) < 0) q = q.map(x => -x);
    prevQ[p] = q;
    for (let c = 0; c < 4; c++) xf16[o12 + 4 + c] = Math.round(q[c] * 32767);
    for (let c = 0; c < 3; c++) xf16[o12 + 8 + c] = ft.w ? Math.round(ft.w[c] / spinMax * 32767) : 0;
  }));
  // (a piece at rest is held where it came to rest: from the first rigid frame after which every frame keeps its centre and
  // its farthest vertex within 1.2 mm of where they end (chosen: under three pixels of the closest shot, spread over the rest
  // of the run; Rapier's contacts leave a resting piece rocking by a fraction of a millimetre, which this hides)
  const restFrom = Array.from({ length: P }, (_, p) => {
    const FTn = allT.length, e = allT[FTn - 1][p], rim = farV[p] < 0 ? null : [Xw[farV[p] * 3] - X0[p * 3], Xw[farV[p] * 3 + 1] - X0[p * 3 + 1], Xw[farV[p] * 3 + 2] - X0[p * 3 + 2]];
    const rimAt = (k) => { if (!rim) return [0, 0, 0]; const r = qrot(allT[k][p].q, rim); return [cen[k][p][0] + r[0], cen[k][p][1] + r[1], cen[k][p][2] + r[2]]; };
    const ce = cen[FTn - 1][p], re = rimAt(FTn - 1);
    let k = FTn - 1;
    while (k - 1 > frames && Math.hypot(...cen[k - 1][p].map((x, c) => x - ce[c])) < 1.2e-3 && Math.hypot(...rimAt(k - 1).map((x, c) => x - re[c])) < 1.2e-3) k--;
    return e ? k : FTn - 1;
  });
  log(`rigid ${(tRigidMs / 1000).toFixed(1)} s for ${tRigid} s at ${fpsR} fps`);
  // ---- dust: what eroded (and grit: intact bits under minCells), flown by the page as chips. The material is gathered into
  // chips by growing each from a particle chosen at random (seeded: every bake the same) to a mass drawn from the power law
  // of impact fragments, N(> m) ~ m^(-D/3) with D = 2.5 (Turcotte 1986, "Fractals and fragmentation", JGR 91: the
  // fragmentation dimension of crushed rock, ice and ceramics, about 2.5), between one particle and eight, one grid cell
  // (what eroded is broken through, damage 0.99, and the damage field resolves a crack over a cell: it is in bits no
  // bigger than that; what held together over more is a meshed piece or grit); a chip takes the nearest particles not yet
  // taken, at the hand-off. (Before, the chips were the particles in each cell of a fixed lattice of four spacings, up to
  // 64 each: on a regular grid, nearly all one size, all drawn as one icosahedron turned the same way and thrown at the
  // hand-off at once: a ring of identical beads where the ice's crushed rim was.) A chip's place and velocity are its particles' mean, its spin their angular momentum
  // about it over their inertia (each particle a cube of side sp), its time when half its particles had broken off (eroded,
  // or their crumbling region hidden; grit: the hand-off), its place then their mean at the hand-off flown back at their mean velocity. Its shape: axes a:b:c, b/a
  // and c/b each between 0.55 and 0.85 (mean 0.7: impact fragments are 2 : sqrt 2 : 1 on average, Fujiwara, Kamimoto and
  // Tsukamoto 1978, Nature 272; the spread chosen to cover the body of their histograms), turned at random (wood: splinters
  // instead, below), its volume its particles'. Only the DUST_CAP heaviest are kept (chosen: 700 a
  // station, because the run's four stations throw theirs within 0.1 s and all are in the air together at T = 0.16 s, so
  // even with all four in view a shot has under 3,000; the fine fraction is STAGE's smoke dust, from the crack events).
  // Each flies at its own terminal speed v_t = sqrt(8 r rho g / (3 rho_air C_d)), r its volume-equivalent radius: across,
  // quadratic drag, s(t) = L ln(1 + v t / L) with L = v_t^2 / g; up and down, gravity with drag of time constant
  // tau = v_t / g; it tumbles at its spin until it lands. It lands on the floor or the station's support and shrinks to
  // nothing within half a second of landing; a chip under a millimetre (it falls at terminal speed and drifts) is gone
  // 0.3 s after it was thrown; none lasts past two seconds. Sorted by the time it was thrown. dust2: tau, landing time, L,
  // end time; dust3: its turn at the start (a rotation vector), its spin, b/a, c/a.
  const DUST_CAP = spec.dustCap ?? 700, D_FRAG = 2.5, M_MAX = 8;
  let rs = 0x2545f491 ^ (spec.seed ?? 1);
  const rnd = () => { rs = (rs + 0x6d2b79f5) | 0; let t = Math.imul(rs ^ (rs >>> 15), 1 | rs); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  // (all of what is crushed: the eroded particles, grit, and every particle of the crumbling regions, which are drawn whole
  // until they spread and then hidden. Format 4 took only the particles that had eroded: the rest of the crushed region,
  // still packed (in the ice 0.7 kg of its 0.82), vanished when it was hidden, and what was left was its eroded rim: a ring)
  const crumbledAt = i => (F.label[i] >= SP ? (goneAt[F.label[i]] >= frames ? tH : Math.min(tH, tContact + after[goneAt[F.label[i]]])) : -1);
  const dustIds = []; for (let i = 0; i < n; i++) if (dustBorn[i] >= 0 || F.label[i] === -2 || F.label[i] >= SP) dustIds.push(i);
  // (their places at the hand-off hashed in cells of two spacings)
  const hC = 2 * sp, hash = new Map(), hk = (a2, b2, c2) => a2 + ',' + b2 + ',' + c2, LB = last.buf;
  const cellOfP = i => [Math.floor(LB[i * R4] / hC), Math.floor(LB[i * R4 + 1] / hC), Math.floor(LB[i * R4 + 2] / hC)];
  for (const i of dustIds) { const k = hk(...cellOfP(i)); let l = hash.get(k); if (!l) hash.set(k, l = []); l.push(i); }
  const taken = new Uint8Array(n), seeds = dustIds.slice();
  for (let j = seeds.length - 1; j > 0; j--) { const k = Math.floor(rnd() * (j + 1)); const x = seeds[j]; seeds[j] = seeds[k]; seeds[k] = x; }
  const bexp = D_FRAG / 3, mLo = Math.pow(M_MAX, -bexp), groups = [];
  for (const s0 of seeds) {
    if (taken[s0]) continue;
    // (its mass: N(> m) ~ m^-b on [1, M_MAX], drawn by inverting it)
    const want = Math.min(M_MAX, Math.max(1, Math.round(Math.pow(1 - rnd() * (1 - mLo), -1 / bexp))));
    const [ca, cb, cc] = cellOfP(s0), sx = LB[s0 * R4], sy = LB[s0 * R4 + 1], sz = LB[s0 * R4 + 2];
    let cand = [];
    // (the cells searched grow until there are enough; at most three cells each way, six spacings)
    for (let reach = 1; reach <= 3; reach++) {
      cand = [];
      for (let a2 = -reach; a2 <= reach; a2++) for (let b2 = -reach; b2 <= reach; b2++) for (let c2 = -reach; c2 <= reach; c2++) {
        const l = hash.get(hk(ca + a2, cb + b2, cc + c2)); if (!l) continue;
        for (const i of l) if (!taken[i]) cand.push([(LB[i * R4] - sx) ** 2 + (LB[i * R4 + 1] - sy) ** 2 + (LB[i * R4 + 2] - sz) ** 2, i]);
      }
      if (cand.length >= want) break;
    }
    cand.sort((x, y) => x[0] - y[0]);
    const mem = cand.slice(0, want).map(x => x[1]); for (const i of mem) taken[i] = 1;
    groups.push(mem);
  }
  const kept = groups.slice().sort((a2, b2) => b2.length - a2.length).slice(0, DUST_CAP), chips = [];
  // (what a chip lands on: the floor and the stands as drawn, the rigid phase's statics, each its hull's face planes: exact
  // segment tests, as tools/solids/hold-check.mjs makes them; Rapier's ray casts on a hull are not exact)
  const hulls = lineHulls(lab);
  const gD = lab.air.g, gAx = spec.grainAxis ? (l => spec.grainAxis.map(x => x / l))(Math.hypot(...spec.grainAxis)) : null;
  // (a chip's flight to where it lands: its time constant, landing time and drag length, as the page flies it)
  const SEG = 5e-4, flight = (p0, v0, r) => {
    const vt = Math.sqrt(8 * r * mat.rho * gD / (3 * lab.air.rho * lab.air.cd)), tau = vt / gD, Ld = vt * vt / gD;
    const at = t => {
      const vh = Math.hypot(v0[0], v0[2]), sh = vh > 1e-9 ? Ld * Math.log(1 + vh * t / Ld) / vh : t, e = 1 - Math.exp(-t / tau);
      return [p0[0] + v0[0] * sh, p0[1] + (v0[1] + gD * tau) * tau * e - gD * tau * t, p0[2] + v0[2] * sh];
    };
    // (it lands where its path first meets the floor or a stand, a radius short of it along the path: each 0.5 ms of its
    // flight a ray from where it was to where it is (2 ms chords cut a stand's corner the curve meets); it stops there, on
    // a top or against a side. Before, it landed on the floor or the station's table at the first 2 ms step below them, up
    // to 2 cm inside, and passed through the rest)
    let tl = 2, a = p0;
    for (let t = SEG; t < 2; t += SEG) {
      const b = at(t), d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d);
      const hit = L > 0 ? pathHit(hulls, a, b) : null;
      if (hit) { tl = Math.max(t - SEG, t - SEG + SEG * (hit.t - r / L)); break; }
      a = b;
    }
    return { tau, tl, Ld };
  };
  // wood: splinters, not chips. What a ball crushes out of wood flies as slivers torn along the grain: their lengths from
  // the same power law as the chips', N(> L) ~ L^-D (D = 2.5, Turcotte 1986), from 2 mm (shorter ones, under a couple of
  // pixels at the director's nearest framing, are not drawn) to 4 cm, each 5 to 30 times as long as it is wide (log-even;
  // its thickness 0.5-0.9 of its width: chosen from photographs of the splinters a split board throws), none holding more
  // than one grid cell of material (the bake's rule for every chip: a longer one is drawn thinner, to an aspect of 30, then
  // shorter). Each starts from one crushed particle (chosen at random, seeded), its place, velocity and time; its long axis
  // along the grain within 0.3 rad (chosen), turned about it at random; it tumbles end over end, about an axis across its
  // length, its tips moving at a fifth of its speed (chosen: high-speed films of splitting wood show splinters turning over
  // within their first few lengths of flight). At most DUST_CAP; the share of the crushed material they hold is in meta
  // (dustDrawnShare): the rest, finer, is the smoke dust's or too fine to see.
  const SPL = { lo: 0.002, hi: 0.04, D: D_FRAG, amin: 5, amax: 30 };
  let drawnV = 0;
  if (gAx) for (let k = 0; k < DUST_CAP && dustIds.length; k++) {
    const u = rnd(), L0 = Math.pow(SPL.lo ** -SPL.D - u * (SPL.lo ** -SPL.D - SPL.hi ** -SPL.D), -1 / SPL.D);
    let A = SPL.amin * Math.pow(SPL.amax / SPL.amin, rnd()), L = L0;
    const cb = 0.5 + 0.4 * rnd(), vol = (l, a) => Math.PI / 4 * l * (l / a) * (l * cb / a);
    if (vol(L, A) > dx ** 3) { A = Math.min(SPL.amax, Math.sqrt(Math.PI / 4 * L ** 3 * cb / dx ** 3)); if (vol(L, A) > dx ** 3) L = Math.cbrt(dx ** 3 * A * A / (Math.PI / 4 * cb)); }
    const v = vol(L, A); drawnV += v;
    const i = dustIds[Math.floor(rnd() * dustIds.length)], v0 = [LB[i * R4 + 4], LB[i * R4 + 5], LB[i * R4 + 6]];
    const t0 = Math.min(tH, dustBorn[i] >= 0 ? Math.max(dustBorn[i], tContact) : F.label[i] >= SP ? crumbledAt(i) : tH);
    const p0 = [0, 1, 2].map(c => LB[i * R4 + c] - v0[c] * (tH - t0) + C[c]);
    // (its long axis: the grain tilted by up to 0.3 rad about an axis across it, then turned about itself at random)
    const across = (w => { const d = w[0] * gAx[0] + w[1] * gAx[1] + w[2] * gAx[2], x = w.map((y, c) => y - d * gAx[c]), l = Math.hypot(...x) || 1; return x.map(y => y / l); })([rnd() - 0.5, rnd() - 0.5, rnd() - 0.5]);
    const tilt = 0.3 * Math.sqrt(rnd()), qt = [...across.map(x => x * Math.sin(tilt / 2)), Math.cos(tilt / 2)];
    const ax = qrot(qt, gAx), qa = qFromTo([1, 0, 0], ax), th = 2 * Math.PI * rnd(), qr = [ax[0] * Math.sin(th / 2), ax[1] * Math.sin(th / 2), ax[2] * Math.sin(th / 2), Math.cos(th / 2)];
    let q = qmul(qr, qa); if (q[3] < 0) q = q.map(x => -x);
    const ha = Math.acos(Math.min(1, q[3])), sh2 = Math.sin(ha), rv = sh2 > 1e-9 ? [0, 1, 2].map(c => q[c] / sh2 * 2 * ha) : [0, 0, 0];
    const tw = (w => { const d = w[0] * ax[0] + w[1] * ax[1] + w[2] * ax[2], x = w.map((y, c) => y - d * ax[c]), l = Math.hypot(...x) || 1; return x.map(y => y / l); })([rnd() - 0.5, rnd() - 0.5, rnd() - 0.5]);
    const w0 = tw.map(x => x * 0.2 * Math.hypot(...v0) / (L / 2));
    const r = Math.cbrt(3 * v / (4 * Math.PI)), { tau, tl, Ld } = flight(p0, v0, r);
    const end = Math.min(t0 + tl + 0.5, t0 + 2, 2 * r < 1e-3 ? t0 + 0.3 : Infinity);
    chips.push({ t0, d: [...p0, t0, ...v0, Math.cbrt(v)], d2: [tau, t0 + tl, Ld, end], d3: [...rv, 1 / A, ...w0, cb / A] });
  }
  if (!gAx) for (const mem of kept) {
    const gn = mem.length, c0 = [0, 0, 0], v0 = [0, 0, 0];
    for (const i of mem) for (let c = 0; c < 3; c++) { c0[c] += LB[i * R4 + c] / gn; v0[c] += LB[i * R4 + 4 + c] / gn; }
    // (its spin: L = sum r x u about the mean, I = sum (|r|^2 1 - r r^T) + n sp^2/6 1, omega = I^-1 L)
    const L = [0, 0, 0], I = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (const i of mem) {
      const r = [0, 1, 2].map(c => LB[i * R4 + c] - c0[c]), u = [0, 1, 2].map(c => LB[i * R4 + 4 + c] - v0[c]), rr = r[0] * r[0] + r[1] * r[1] + r[2] * r[2] + sp * sp / 6;
      L[0] += r[1] * u[2] - r[2] * u[1]; L[1] += r[2] * u[0] - r[0] * u[2]; L[2] += r[0] * u[1] - r[1] * u[0];
      for (let a2 = 0; a2 < 3; a2++) for (let b2 = 0; b2 < 3; b2++) I[a2 * 3 + b2] += (a2 === b2 ? rr : 0) - r[a2] * r[b2];
    }
    const w0 = solve3(I, L);
    // (thrown when half its particles had broken off; grit with the hand-off)
    const born = mem.map(i => (dustBorn[i] >= 0 ? Math.max(dustBorn[i], tContact) : F.label[i] >= SP ? crumbledAt(i) : tH)).sort((x, y) => x - y), t0 = Math.min(tH, born[Math.floor((gn - 1) / 2)]);
    const p0 = c0.map((x, c) => x - v0[c] * (tH - t0) + C[c]);
    // (its turn: uniform (Shoemake))
    const u1 = rnd(), u2 = rnd(), u3 = rnd();
    let q = [Math.sqrt(1 - u1) * Math.sin(2 * Math.PI * u2), Math.sqrt(1 - u1) * Math.cos(2 * Math.PI * u2), Math.sqrt(u1) * Math.sin(2 * Math.PI * u3), Math.sqrt(u1) * Math.cos(2 * Math.PI * u3)];
    if (q[3] < 0) q = q.map(x => -x);
    const ha = Math.acos(Math.min(1, q[3])), sh2 = Math.sin(ha), rv = sh2 > 1e-9 ? [0, 1, 2].map(c => q[c] / sh2 * 2 * ha) : [0, 0, 0];
    const ba = 0.55 + 0.3 * rnd(), cb2 = 0.55 + 0.3 * rnd();
    // (its volume-equivalent radius: n particles of volume sp^3)
    const r = sp * Math.cbrt(3 * gn / (4 * Math.PI)), { tau, tl, Ld } = flight(p0, v0, r);
    const end = Math.min(t0 + tl + 0.5, t0 + 2, 2 * r < 1e-3 ? t0 + 0.3 : Infinity);
    chips.push({ t0, d: [...p0, t0, ...v0, sp * Math.cbrt(gn)], d2: [tau, t0 + tl, Ld, end], d3: [...rv, ba, ...w0, ba * cb2] });
  }
  chips.sort((a2, b2) => a2.t0 - b2.t0);
  const dust = chips.flatMap(c2 => c2.d), dust2 = chips.flatMap(c2 => c2.d2), dust3 = chips.flatMap(c2 => c2.d3);
  // ---- the ball out: where it crosses the exit plane (or stops)
  let ballOut = null;
  for (let k = 0; k < framesR; k++) { const x = rball[k * 6]; if (x >= st.window.exit) { ballOut = { t: +(tH + k / fpsR).toFixed(6), p: [...rball.subarray(k * 6, k * 6 + 3)].map(v => +v.toFixed(5)), v: [...rball.subarray(k * 6 + 3, k * 6 + 6)].map(v => +v.toFixed(4)) }; break; } }
  if (!ballOut) { const k = framesR - 1; ballOut = { stopped: true, t: +(tH + k / fpsR).toFixed(6), p: [...rball.subarray(k * 6, k * 6 + 3)].map(v => +v.toFixed(5)), v: [...rball.subarray(k * 6 + 3, k * 6 + 6)].map(v => +v.toFixed(4)) }; }
  events.push({ t: +tH.toFixed(6), kind: SP > 8 ? 'shatter' : SP > 1 ? 'break' : 'split', p: C.map(x => +x.toFixed(4)), speed: 0, energy: 0, mass: +(n * mat.rho * solver.Vp).toFixed(4), size: 0, count: SP, material: spec.material });
  // ---- momentum and energy over the MPM phase: what the ball lost against what the target (and the supports) took
  const totals = particleTotals(last.buf, solver), J = last.cols.map(c => c.impulse);
  const ballP = last.cols[0].velocity.map(x => x * MB), dP = tot0.p.map((x, c) => x - ballP[c]);
  const supportJ = J.slice(1).reduce((s, j) => s.map((x, c) => x + j[c]), [0, 0, 0]);
  const mTarget = n * mat.rho * solver.Vp, gImp = [0, -mTarget * lab.air.g * (tMPM), 0];
  const momentum = { ballLost: dP.map(x => +x.toFixed(4)), targetGained: totals.p.map(x => +x.toFixed(4)), supports: supportJ.map(x => -x).map(x => +x.toFixed(4)), gravity: gImp.map(x => +x.toFixed(4)) };
  const keBall = 0.5 * MB * last.cols[0].velocity.reduce((s, x) => s + x * x, 0), energy = { ballLost: +(tot0.ke - keBall).toFixed(3), targetKinetic: +totals.ke.toFixed(3) };
  // ---- write
  const w = (name, arr) => { writeFileSync(out + name, Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength)); return arr.byteLength; };
  // (vertices in their new order: bending pieces first)
  const P3 = (A, k = 3) => { const o2 = new A.constructor(V * k); for (let j = 0; j < V; j++) for (let c = 0; c < k; c++) o2[j * k + c] = A[vorder[j] * k + c]; return o2; };
  const nrm8 = new Int8Array(V * 4);
  for (let j = 0; j < V; j++) { const v = vorder[j]; for (let c = 0; c < 3; c++) nrm8[j * 4 + c] = Math.round(M.normal[v * 3 + c] * 127); nrm8[j * 4 + 3] = Math.round(M.crack[v] * 127); }
  const idx2 = new Uint32Array(M.index.length); for (let j = 0; j < M.index.length; j++) idx2[j] = newOf[M.index[j]];
  const piece2 = new Uint16Array(V); for (let j = 0; j < V; j++) piece2[j] = M.piece[vorder[j]];
  const wn8 = new Int8Array(WM.position.length / 3 * 4); for (let v = 0; v < WM.position.length / 3; v++) for (let c = 0; c < 3; c++) wn8[v * 4 + c] = Math.round(WM.normal[v * 3 + c] * 127);
  let bytes = 0;
  bytes += w('mesh_rest', P3(Xw)); bytes += w('mesh_nrm', nrm8); bytes += w('mesh_piece', piece2); bytes += w('mesh_index', idx2);
  // (when the crack reached each vertex: microseconds after the contact, 65535 never)
  const arr16 = new Uint16Array(V); for (let j = 0; j < V; j++) { const a = arrive[vorder[j]]; arr16[j] = a === Infinity ? 65535 : Math.min(65534, Math.max(0, Math.round((a - tContact) * 1e6))); }
  bytes += w('mesh_arrive', arr16);
  // (erodeLayers: when each vertex of a chunk of eroded material went, microseconds after the contact; 65535 never)
  if (layers) { const g16 = new Uint16Array(V); for (let j = 0; j < V; j++) { const a = vGone[vorder[j]]; g16[j] = a === Infinity ? 65535 : Math.min(65534, Math.max(0, Math.round((a - tContact) * 1e6))); } bytes += w('mesh_gone', g16); }
  bytes += w('xf', xf16); bytes += w('xf_box', box); bytes += w('piece_rest', Float32Array.from(X0)); bytes += w('resid', resid); bytes += w('resid_scale', residScale);
  bytes += w('whole_rest', Float32Array.from(WM.position.map((x, j) => x + C[j % 3]))); bytes += w('whole_nrm', wn8); bytes += w('whole_index', WM.index);
  bytes += w('mpm_ball', Float32Array.from(ballTrack)); bytes += w('rigid_ball', rball); bytes += w('dust', Float32Array.from(dust)); bytes += w('dust2', Float32Array.from(dust2)); bytes += w('dust3', Float32Array.from(dust3));
  const meta = {
    station: st.id, solver: SOLVER, material: spec.material, label: mat.label, look: mat.look, grainAxis: spec.grainAxis ?? null,
    fps, ...(kE ? { fpsEarly: fpsE, tEarly: +after[kE].toFixed(7), frameTimes: after.map(x => +x.toFixed(8)) } : {}), ...(tRate ? { timeRate: tRate } : {}), fpsRigid: fpsR, rigidRate: rRate, rigidScale: RIGID_SCALE, frames, framesRigid: framesR, tContact: +tContact.toFixed(7), tHandoff: +tH.toFixed(7), duration: +(tH + (framesR - 1) / fpsR).toFixed(6),
    ballIn, ballOut, ballFree: { p: fl.p, v: fl.v }, events,
    pieces: F.pieces.length, solidPieces: SP, pieceMass: F.pieces.map(p => +(p.cells * mat.rho * solver.Vp).toFixed(6)), grit: F.grit.length, dustParticles: F.dust, dustSamples: dust.length / 8, dustCap: DUST_CAP, dustChipsFormed: groups.length, dustGathered: dustIds.length, ...(gAx ? { dustShape: 'splinters', dustDrawnShare: +(drawnV / (dustIds.length * sp ** 3)).toFixed(5) } : {}),
    gripped, ...(layers ? { gone: { file: 'mesh_gone', unit: 1e-6, never: 65535, chunks: chunkOf.filter(x => x >= 0).length, particles: chunkOf.reduce((t2, x, p2) => t2 + (x >= 0 ? F.pieces[p2].cells : 0), 0) } } : {}),
    format: 5, contactCompliance: compliance, vertexCount: V, triangleCount: T, whole: { vertexCount: WV, triangleCount: WM.index.length / 3, frames: kArrive + 1, openFrame: kWhole },
    arrive: { file: 'mesh_arrive', unit: 1e-6, never: 65535, first: +(firstArrive - tContact).toFixed(7), byDamage, byParting, byPiece, unreached, front: crackFront },
    bending: { pieces: deforming.filter(Boolean).length, vertices: defCount }, spinScale: spinMax, restFrom, goneAt: goneAt.map(k => (k === Infinity ? -1 : k)), particles: n, dx, grid, substep: dt, substepsPerFrame: per,
    momentum, energy, bytes, freed: SP, simMs: +simMs.toFixed(0),
    timing: { mpmSeconds: +(simMs / 1000).toFixed(2), msPerSubstep: +(simMs / substeps).toFixed(4), rigidSeconds: +(tRigidMs / 1000).toFixed(2), totalSeconds: +((performance.now() - T0) / 1000).toFixed(1) },
    // (the bake's own checks: momentum along the line of fire balanced, no energy made, the film's rate)
    checks: {
      momentumResidual: +(Math.abs((momentum.targetGained[0] - momentum.supports[0]) - momentum.ballLost[0]) / Math.max(Math.abs(momentum.ballLost[0]), 1e-9)).toFixed(6),
      energyMade: energy.targetKinetic > energy.ballLost, fpsAtLeast1000: fps >= 1000,
    },
  };
  writeFileSync(out + 'meta.json', JSON.stringify(meta, null, 1));
  // (SOLIDS_KEEP=1: the scratch frames kept, to read the damage field frame by frame)
  if (!process.env.SOLIDS_KEEP) rmSync(scratch, { recursive: true, force: true });
  log(`wrote ${out} (${(bytes / 1e6).toFixed(1)} MB); ball out ${JSON.stringify(ballOut)}`);
  await closeGpu();
  return meta;
}

// quaternions [x, y, z, w]: rotate, conjugate, multiply; from a rotation matrix (row-major)
function qrot(q, v) { const [x, y, z, w] = q, ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2], iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2]; return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x]; }
const qconj = q => [-q[0], -q[1], -q[2], q[3]];
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
function mat3ToQuat(m) {
  const [a, b, c, d, e, f, g, h, i] = m, tr = a + e + i; let q;
  if (tr > 0) { const s = 0.5 / Math.sqrt(tr + 1); q = [(h - f) * s, (c - g) * s, (d - b) * s, 0.25 / s]; }
  else if (a > e && a > i) { const s = 2 * Math.sqrt(1 + a - e - i); q = [0.25 * s, (b + d) / s, (c + g) / s, (h - f) / s]; }
  else if (e > i) { const s = 2 * Math.sqrt(1 + e - a - i); q = [(b + d) / s, 0.25 * s, (f + h) / s, (c - g) / s]; }
  else { const s = 2 * Math.sqrt(1 + i - a - e); q = [(c + g) / s, (f + h) / s, 0.25 * s, (d - b) / s]; }
  const l = Math.hypot(...q); return q.map(x => x / l);
}
// a piece's rigid motion from its vertices' rest (X) to current (x) places: rotation by polar decomposition, the rms and
// largest distance of the vertices from it
// the eroded material cut into chunks for erodeLayers: each region of eroded particles (face neighbours on the rest lattice;
// one under REGION_MIN particles is left as it was, in its fragment's crack band) grown into chunks of particles that went
// within the same 10 us, then each chunk under K particles merged into the neighbour that went nearest its time, until none
// is (K: at least 40, and enough that a station has at most about 200 chunks; chosen, so the pieces stay few: each one is a
// transform at every frame). Returns each particle's chunk (-1: none)
const REGION_MIN = 20, CHUNK_BIN = 1e-5;
function erodedChunks(rest, L, goneT, t0) {
  const n = goneT.length, [nx, ny, nz] = L.n, cellOf = new Int32Array(n), owner = new Int32Array(nx * ny * nz).fill(-1);
  for (let i = 0; i < n; i++) { const a = Math.floor((rest[i * 3] - L.min[0]) / L.spacing), b = Math.floor((rest[i * 3 + 1] - L.min[1]) / L.spacing), c = Math.floor((rest[i * 3 + 2] - L.min[2]) / L.spacing); cellOf[i] = a + nx * (b + ny * c); owner[cellOf[i]] = i; }
  const nbrs = function* (i) { const ci = cellOf[i], a = ci % nx, b = Math.floor(ci / nx) % ny, c = Math.floor(ci / (nx * ny)); for (const [da, db, dc] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) { const A = a + da, B = b + db, Cc = c + dc; if (A < 0 || B < 0 || Cc < 0 || A >= nx || B >= ny || Cc >= nz) continue; const q = owner[A + nx * (B + ny * Cc)]; if (q >= 0) yield q; } };
  const grow = (lab, ok, same) => { let id = 0; for (let i = 0; i < n; i++) { if (!ok(i) || lab[i] >= 0) continue; const st = [i]; lab[i] = id; while (st.length) { const j = st.pop(); for (const q of nbrs(j)) if (lab[q] < 0 && ok(q) && same(j, q)) { lab[q] = id; st.push(q); } } id++; } return id; };
  const region = new Int32Array(n).fill(-1), nr = grow(region, i => goneT[i] >= 0, () => true), rs = new Int32Array(nr);
  for (let i = 0; i < n; i++) if (region[i] >= 0) rs[region[i]]++;
  const big = i => region[i] >= 0 && rs[region[i]] >= REGION_MIN, bin = i => Math.round((goneT[i] - t0) / CHUNK_BIN);
  let E = 0; for (let i = 0; i < n; i++) if (big(i)) E++;
  const K = Math.max(40, Math.ceil(E / 200)), chunk = new Int32Array(n).fill(-1), nc = grow(chunk, big, (j, q) => bin(j) === bin(q));
  // (union-find over the chunks, each with its size and mean time)
  const par = Int32Array.from({ length: nc }, (_, j) => j), size = new Float64Array(nc), tsum = new Float64Array(nc);
  const find = x => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  for (let i = 0; i < n; i++) if (chunk[i] >= 0) { size[chunk[i]]++; tsum[chunk[i]] += goneT[i]; }
  for (let pass = 0; pass < 64; pass++) {
    const best = new Map();
    for (let i = 0; i < n; i++) {
      if (chunk[i] < 0) continue; const a = find(chunk[i]); if (size[a] >= K) continue;
      for (const q of nbrs(i)) {
        if (chunk[q] < 0) continue; const b = find(chunk[q]); if (b === a) continue;
        const d = Math.abs(tsum[b] / size[b] - tsum[a] / size[a]), cur = best.get(a);
        if (!cur || d < cur[1] || (d === cur[1] && size[b] > size[cur[0]])) best.set(a, [b, d]);
      }
    }
    if (!best.size) break;
    for (const [a0, [b0]] of best) { const a = find(a0), b = find(b0); if (a === b || size[a] >= K) continue; par[a] = b; size[b] += size[a]; tsum[b] += tsum[a]; }
  }
  const ids = new Map(), out = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) if (chunk[i] >= 0) { const r = find(chunk[i]); if (!ids.has(r)) ids.set(r, ids.size); out[i] = ids.get(r); }
  return out;
}

function fitVerts(vs, X, x) {
  if (!vs.length) return { q: [0, 0, 0, 1], t: [0, 0, 0], rms: 0, max: 0 };
  const cX = [0, 0, 0], cx = [0, 0, 0];
  for (const v of vs) for (let c = 0; c < 3; c++) { cX[c] += X[v * 3 + c]; cx[c] += x[v * 3 + c]; }
  for (let c = 0; c < 3; c++) { cX[c] /= vs.length; cx[c] /= vs.length; }
  const A = new Float64Array(9);
  for (const v of vs) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) A[i * 3 + j] += (x[v * 3 + i] - cx[i]) * (X[v * 3 + j] - cX[j]);
  const q = mat3ToQuat(polar(A)), RX = qrot(q, cX), t = [cx[0] - RX[0], cx[1] - RX[1], cx[2] - RX[2]];
  let ss = 0, mx = 0;
  for (const v of vs) { const r = qrot(q, [X[v * 3], X[v * 3 + 1], X[v * 3 + 2]]); const d = Math.hypot(x[v * 3] - r[0] - t[0], x[v * 3 + 1] - r[1] - t[1], x[v * 3 + 2] - r[2] - t[2]); ss += d * d; mx = Math.max(mx, d); }
  return { q, t, rms: Math.sqrt(ss / vs.length), max: mx };
}

function rotInv(q, v) {   // rotate v by the inverse of unit quaternion q
  const [x, y, z, w] = [-q[0], -q[1], -q[2], q[3]];
  const ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2], iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2];
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}

export { boxSdf, standOf } from '../../web/src/solids/targets.js';
// (the shortest turn taking unit a to unit b)
const qFromTo = (a, b) => { const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; if (d < -0.999999) return Math.abs(a[0]) < 0.9 ? [0, -a[2], a[1], 0].map((x, i, q) => x / Math.hypot(...q)) : [a[2], 0, -a[0], 0].map((x, i, q) => x / Math.hypot(...q)); const c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], q = [c[0], c[1], c[2], 1 + d], l = Math.hypot(...q); return q.map(x => x / l); };
// (x with A x = b, A 3x3 row-major, by Cramer's rule; 0 when A is singular)
function solve3(A, b) {
  const det = M3 => M3[0] * (M3[4] * M3[8] - M3[5] * M3[7]) - M3[1] * (M3[3] * M3[8] - M3[5] * M3[6]) + M3[2] * (M3[3] * M3[7] - M3[4] * M3[6]);
  const D = det(A); if (!(Math.abs(D) > 1e-300)) return [0, 0, 0];
  return [0, 1, 2].map(c => { const M3 = A.slice(); for (let r = 0; r < 3; r++) M3[r * 3 + c] = b[r]; return det(M3) / D; });
}
