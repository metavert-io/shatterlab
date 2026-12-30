// The burst test, a bottle of water: a single shot. A sealing head is lowered onto the finish of a full litre bottle, grips
// it and lifts it to hang by its finish; water is pumped in at 1 MPa/s (ISO 7458's Method B) until the hoop stress reaches
// the glass's strength; the wall bursts (daedala/solvers/glass-bottle: the crack network on the wall, the pieces, the
// burst's energy); the pieces as rigid bodies (Rapier: tools/glass/bottle-run.mjs, which has the test's timeline, the head
// and what the pieces strike); the water in
// Daedala's liquid solver on the GPU (headless, Dawn), written as a points cache, with each particle's share of a full
// neighbourhood (dens: under a third, a drop on its own) and the whitewater the solver makes from it
// (daedala/solvers/liquid-whitewater: spray, foam and bubbles by Ihmsen et al. 2012's potentials) as a second cache.
//   node --import ./tools/register.mjs tools/glass/bake-bottle.mjs [--at x,y,z] [--seconds 1.0] [--dx 0.009]
// web/public/data/glass/bottle/: meta.json (the timeline: tHit, the burst; the head and its law, the frame, checks), pieces.bin (per piece: kind, n, then (u, v) x n
// and the corners' crack times x n), times.bin, tracks.bin and poses.bin (the pieces' kept frames: as tools/glass/bake.mjs's,
// the poses as floats, p and q), lines.bin, spray.bin, water/ (the caches).
import { writeFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, DAEDALA_DIR } from '../daedala-dir.mjs';
import { burstSpray, WATER } from 'daedala/solvers/glass-bottle';
import { createLiquid } from 'daedala/solvers/liquid';
import { createWhitewater } from 'daedala/solvers/liquid-whitewater';
import { SODA_LIME } from 'daedala/solvers/glass-cracks';
import { bottleSetup, bottleShards, shapeOf } from './bottle-run.mjs';
import { loadRapier } from '../../web/src/glass/run.js';

const { getGpu, closeGpu } = await import(pathToFileURL(resolve(DAEDALA_DIR, 'src/host/gpu.js')).href);
const { createCacheWriter } = await import(pathToFileURL(resolve(DAEDALA_DIR, 'src/cache/writer.js')).href);

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
// where the test frame stands (its table's centre on the floor) and its table's height: lab.json's 'bottle' station (its centre
// is the table's top), unless --at x,y,z says otherwise; without the station, a place clear of the line
const LAB = JSON.parse(readFileSync(resolve(ROOT, 'web/src/shared/lab.json'), 'utf8')), ST = LAB.stations.find(s => s.id === 'bottle');
const AT = arg('at', ST ? `${ST.centre[0]},0,${ST.centre[2]}` : '-5,0,3.2').split(',').map(Number), TABLE = ST ? ST.centre[1] : 0.75, seconds = +arg('seconds', 1.0), dx = +arg('dx', 0.009);
const t0 = performance.now();

// ---- the bottle, the test, the burst, the pieces' release (bottle-run.mjs)
const B = bottleSetup({ at: AT, table: TABLE }), { S, pBurst, base, fr, pieces, K, head, press, rnd } = B;
const tHit = head.tHit, foot = [base[0], base[1] + head.hang, base[2]];   // (the burst, and the bottle's foot as it hangs then)

// ---- the pieces: rigid bodies (Rapier) from their release, striking the table, the floor, the tray's rim, the pillars, the
// head, the shoulder and neck held in it, and one another; out of the studio, gone
const F = LAB.studio.floor, studio = { min: [F.min[0], -0.05, F.min[2]], max: [F.max[0], LAB.studio.ceiling ?? 6.5, F.max[2]] };
const Sh = bottleShards(await loadRapier(), B, { seconds, floor: AT[1], studio });
const tShards = performance.now() - t0;

// ---- the water: the bottle's inside, full to the gasket on its finish, laid with particles at rest as it hangs at the
// burst, given the burst's velocity, run on the GPU. (The water in the shoulder and the neck stays at rest: their glass is
// whole, held in the head; it falls from them once the body's water has gone.)
const gpu = await getGpu();
// (the frame's table has a drip tray, 1.2 m square: the water pools in it; water's surface tension 0.072 N/m at 20 C)
const size = [1.2, 0.62, 1.2], origin = [base[0] - size[0] / 2, base[1], base[2] - size[2] / 2], n = size.map(s => Math.round(s / dx));
const sp = dx / 2, pos = [], vel = [], yTop0 = S.base + 0.002 + fr.H;
const inside = (x, y, z) => { const r = Math.hypot(x - foot[0], z - foot[2]), h = y - foot[1]; if (h < S.base || h > S.H - sp * 0.3) return false; if (h < S.body) return r < S.Ri - sp * 0.3; if (h < S.body + S.shoulder) { const a = (h - S.body) / S.shoulder, s = (1 - Math.cos(a * Math.PI)) / 2; return r < S.Ri + (S.ri - S.Ri) * s - sp * 0.3; } return r < S.ri - sp * 0.3; };
for (let y = foot[1] + S.base + sp / 2; y < foot[1] + S.H; y += sp) for (let x = foot[0] - S.R; x < foot[0] + S.R; x += sp) for (let z = foot[2] - S.R; z < foot[2] + S.R; z += sp) {
  const jx = x + (rnd() - 0.5) * sp * 0.4, jy = y + (rnd() - 0.5) * sp * 0.4, jz = z + (rnd() - 0.5) * sp * 0.4;
  if (!inside(jx, jy, jz)) continue;
  pos.push(jx, jy, jz); vel.push(...(jy - foot[1] > yTop0 ? [0, 0, 0] : K.velocity(jx - foot[0], jy - foot[1], jz - foot[2])));
}
const Vp = sp ** 3, NP0 = pos.length / 3;
const sim = createLiquid(gpu.renderer, { nx: n[0], ny: n[1], nz: n[2], dx, origin, particles: Math.ceil(NP0 * 1.05), perCell: 8, gravity: [0, -9.81, 0], density: WATER.rho, transfer: 'apic', pressure: 'mgpcg', iterations: 24, tolerance: 1e-4, sides: { x0: 'wall', x1: 'wall', z0: 'wall', z1: 'wall', y0: 'wall', y1: 'open' }, surfaceTension: 0.072, minSubsteps: 1, maxSubsteps: 12, cfl: 1 });
sim.setParticles(Float32Array.from(pos), Float32Array.from(vel));
const dir = resolve(ROOT, 'web/public/data/glass/bottle'); mkdirSync(dir, { recursive: true });
const fps = 240, frames = Math.round(seconds * fps);
const box = [origin.map(v => v - 0.3), origin.map((v, k) => v + size[k] + 0.3)];
const writer = createCacheWriter(resolve(dir, 'water'), { root: resolve(ROOT, 'web/public/data'), kind: 'points', fps, box, attributes: [{ name: 'dens', min: 0, max: 1 }], meta: { dx, t0: tHit } });
// whitewater: the solver's own (its rates and weighting chosen for this water: the burst throws it out at 1 to 2.5 m/s, so
// the kinetic weighting starts at 0.5 m/s, where the solver's default, for surf, starts at 2.5)
const white = createWhitewater(gpu.renderer, sim, { count: 65536, tries: 8192, speed: [0.5, 2.5], trappedAir: 8, crest: 12, life: [0.4, 1.6] });
const wwriter = createCacheWriter(resolve(dir, 'water/whitewater'), { root: resolve(ROOT, 'web/public/data'), kind: 'points', fps, box, attributes: [{ name: 'kind', min: 0, max: 2 }, { name: 'age', min: 0, max: 10 }, { name: 'life', min: 0, max: 10 }], meta: { dx, t0: tHit } });
// each particle's neighbours within two spacings, over what a particle inside the water has (a full neighbourhood)
const R2 = (2 * sp) ** 2, FULL = (4 / 3) * Math.PI * 8 * 0.74;
const densOf = P => {
  const n = P.length / 3, cell = 2 * sp, grid = new Map(), key = (i, j, k) => (i * 73856093) ^ (j * 19349663) ^ (k * 83492791), d = new Float32Array(n);
  for (let a = 0; a < n; a++) { const k = key(Math.floor(P[a * 3] / cell), Math.floor(P[a * 3 + 1] / cell), Math.floor(P[a * 3 + 2] / cell)); (grid.get(k) ?? grid.set(k, []).get(k)).push(a); }
  for (let a = 0; a < n; a++) {
    const ci = Math.floor(P[a * 3] / cell), cj = Math.floor(P[a * 3 + 1] / cell), ck = Math.floor(P[a * 3 + 2] / cell); let c = 0;
    for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) for (let k = ck - 1; k <= ck + 1; k++) for (const b of grid.get(key(i, j, k)) ?? []) { const dx2 = P[a * 3] - P[b * 3], dy = P[a * 3 + 1] - P[b * 3 + 1], dz = P[a * 3 + 2] - P[b * 3 + 2]; if (b !== a && dx2 * dx2 + dy * dy + dz * dz < R2) c++; }
    d[a] = Math.min(1, c / FULL);
  }
  return d;
};
let whiteMost = 0;
const keep = async () => {
  const { pos: P4, vel: V4 } = await sim.readback(), P = [], Vv = [];
  for (let i = 0; i < P4.length / 4; i++) if (P4[i * 4 + 3] > 0.5) { P.push(P4[i * 4], P4[i * 4 + 1], P4[i * 4 + 2]); Vv.push(V4[i * 4], V4[i * 4 + 1], V4[i * 4 + 2]); }
  const PF = Float32Array.from(P);
  writer.add({ P: PF, v: Float32Array.from(Vv), extras: { dens: densOf(PF) } });
  let W; try { W = await white.pool.readback(); } catch { W = { kind: [], pos: [], vel: [] }; }   // (before its first step it is not on the GPU)
  let nw = 0; for (let i = 0; i < W.kind.length; i++) if (W.vel[i * 4 + 3] > 0) nw++;
  const WP = new Float32Array(3 * nw), Wv = new Float32Array(3 * nw), kind = new Float32Array(nw), age = new Float32Array(nw), life = new Float32Array(nw);
  for (let i = 0, m = 0; i < W.kind.length; i++) if (W.vel[i * 4 + 3] > 0) { for (let c = 0; c < 3; c++) { WP[m * 3 + c] = W.pos[i * 4 + c]; Wv[m * 3 + c] = W.vel[i * 4 + c]; } kind[m] = W.kind[i]; age[m] = W.pos[i * 4 + 3]; life[m] = W.vel[i * 4 + 3]; m++; }
  wwriter.add({ P: WP, v: Wv, extras: { kind, age, life } }); whiteMost = Math.max(whiteMost, nw);
  return P.length / 3;
};
let slump = null;
const counts = [await keep()];
const t1 = performance.now();
for (let f = 1; f <= frames; f++) {
  sim.step(1 / fps, 'auto'); white.step(1 / fps); counts.push(await keep());
  if (f === Math.round(0.3 * fps)) { const { pos: P4 } = await sim.readback(); let top = -1; for (let i = 0; i < P4.length / 4; i++) if (P4[i * 4 + 3] > 0.5) top = Math.max(top, P4[i * 4 + 1]); slump = top - base[1]; }
}
const manifest = writer.close(), wmanifest = wwriter.close();
const tWater = performance.now() - t1;
// the water kept in the box over the first 0.1 s (before any leaves it), as a check of the solver's volume
const kept01 = counts[Math.round(0.1 * fps)] / counts[0];
await closeGpu?.();

// ---- what the page needs
const P = [pieces.length];
for (const pc of pieces) {
  const poly = pc.poly ?? [], nn = poly.length / 2;
  P.push(pc.kind === 'wall' ? 0 : pc.kind === 'base' ? 1 : 2, nn, ...poly, ...(pc.times ?? new Array(nn).fill(0)).map(t => t + tHit));
}
// the pieces' kept frames: the frames' times; per piece its number of records and their frames; the records' poses (p, q)
const TR = [pieces.length], PO = [];
for (const tr of Sh.tracks) { TR.push(tr.f.length, ...tr.f); PO.push(...tr.p); }
const lines = []; for (const l of fr.lines) { const nn = l.pts.length / 3; lines.push(nn); for (let k = 0; k < nn; k++) lines.push(l.pts[k * 3], l.pts[k * 3 + 1], l.pts[k * 3 + 2] + tHit); }
// the spray through the cracks: p (3), v (3), t, size each
const spray = burstSpray(fr, S, { centre: foot, count: 3000, uJ: K.uJ }), Sp = [];
for (const d of spray) Sp.push(...d.p, ...d.v, d.t + tHit, d.size);
const files = { 'pieces.bin': new Float32Array(P), 'times.bin': new Float32Array(Sh.frameTimes), 'tracks.bin': Int32Array.from(TR), 'poses.bin': new Float32Array(PO), 'lines.bin': new Float32Array(lines), 'spray.bin': new Float32Array(Sp) };
rmSync(resolve(dir, 'segments.bin'), { force: true });   // (the pieces' old exact segments: kept frames now)
let bytes = manifest.bytes + wmanifest.bytes; for (const [f, a] of Object.entries(files)) { writeFileSync(resolve(dir, f), Buffer.from(a.buffer)); bytes += a.byteLength; }

// the energy the bottle holds at the burst against the work the pump did (a thin closed cylinder free to lengthen: its
// volume grows by (5/2 - 2 nu) p R / E t of itself), and the water that took
const comp = 1 / WATER.K + (2.5 - 2 * SODA_LIME.nu) * S.Rm / (SODA_LIME.E * S.wall), pumped = pBurst * S.volume * comp, work = pBurst * pBurst * S.volume * comp / 2;
const meta = {
  station: 'bottle', solver: 'Daedala glass-bottle: the wall bursts at its hoop stress (crack network on the wall), the pieces as rigid bodies (Rapier), the water in the liquid solver (GPU)',
  material: 'soda-lime container glass, water', fps: 4000, waterFps: fps, duration: tHit + seconds, continuous: false, rigid: true, frames: Sh.frameTimes.length,
  at: AT, table: TABLE, base, foot, tHit, shape: shapeOf(S, fr), head, press: { ...press, tray: [size[0], 0.03, size[2]] },
  test: { standard: 'ISO 7458:1984, Method B (3.2): suspended by the finish, a resilient seal on the sealing surface, water within 5 C of ambient, 10 +- 2 bar/s until it breaks', rate: head.rate, pBurst, tPump: head.tPump, tHit },
  died: [...Sh.died].map((t, i) => [i, t]).filter(([, t]) => t < Infinity),
  events: [{ t: tHit, kind: 'shatter', p: [foot[0], foot[1] + S.body / 2, foot[2]], speed: SODA_LIME.vT, energy: K.energy + K.Ewater, mass: S.glassMass, size: 0.08, count: pieces.length, material: 'glass bottle' }, ...Sh.events.map(e => ({ ...e, p: e.p.map(x => +x.toFixed(4)) }))],
  checks: {
    burstPressure: pBurst, hoopAtBurst: pBurst * S.Rm / S.wall, strength: S.strength, measuredBurst: [2.8e6, 4.0e6], rate: head.rate, ramp: tHit - head.tPump,
    firstFork: fr.stats.firstFork?.at, mirror: fr.stats.mirror, vMax: fr.stats.vMax, cracks: fr.stats.cracks, forks: fr.stats.forks, pieces: pieces.length,
    volume: S.volume, particles: NP0, particleVolume: NP0 * Vp, waterKeptAt01: kept01, Ewater: K.Ewater, Eglass: K.Eglass, pumpWork: work, pumped, vWall: K.vWall, uJ: K.uJ, spray: spray.length, slumpedAt03: slump,
    glassMass: S.glassMass, waterMass: S.waterMass, clamp: head.clamp.force, whitewaterMost: whiteMost, tBase: B.tBase, uBase: B.uBase,
    neckMass: pieces.find(p => p.kind === 'neck').mass, records: TR.length - 1 - pieces.length, settled: Sh.settled, steps: Sh.steps,
  },
  files: [...Object.keys(files), 'water/cache.json', 'water/whitewater/cache.json'], bytes, bakeMs: Math.round(performance.now() - t0), shardsMs: Math.round(tShards), waterMs: Math.round(tWater), cells: n, dx,
};
writeFileSync(resolve(dir, 'meta.json'), JSON.stringify(meta));
console.log(`bottle: ${pieces.length} pieces, ${NP0} water particles (${(NP0 * Vp * 1000).toFixed(3)} L of ${(S.volume * 1000).toFixed(3)}), ${frames} water frames, ${(bytes / 1e6).toFixed(2)} MB, baked in ${((performance.now() - t0) / 1000).toFixed(1)} s (water ${(tWater / 1000).toFixed(1)} s)`);
console.log('checks', JSON.stringify(meta.checks));
process.exit(0);
