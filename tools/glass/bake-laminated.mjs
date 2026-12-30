// The laminated pane's bake: the laminate (Daedala's glass-laminate on the cloth solver) from first contact to 1.6 s, the
// pieces' poses kept at 1,000 frames a second through the impact (the first 0.1 s from the ball at the entry plane), 240
// to 0.3 s and 120 after (the sheet has come to rest). web/public/data/glass/laminated/: meta.json, pieces.bin (as
// tools/glass/bake.mjs), times.bin (Float32: the frames' times), frames.bin (Int16 per frame per piece: p (3) in units of
// 0.05 mm from the pane's centre, q (4) x 32767), lines.bin (n, release, ply, (u, v, t) x n).
//   node --import ./tools/register.mjs tools/glass/bake-laminated.mjs [--speed m/s]
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT } from '../daedala-dir.mjs';
import { ballInOf } from '../../web/src/glass/run.js';
import { createLaminatedRun, FRAME_FAST, FRAME_SLOW, FAST_FOR } from '../../web/src/glass/laminated.js';

const id = 'laminated', duration = 1.6, PQ = 2e4;   // (positions in 0.05 mm steps)
const lab = JSON.parse(readFileSync(resolve(ROOT, 'web/src/shared/lab.json'), 'utf8'));
const station = lab.stations.find(s => s.id === id);
const inFile = resolve(ROOT, `web/public/data/gauntlet/ball-in/${id}.json`);
let ballIn = existsSync(inFile) ? JSON.parse(readFileSync(inFile, 'utf8')) : ballInOf(station, lab);
// --speed <m/s>: the ball fired at another speed, the same direction (a held ball, for stills and checks)
const sp = process.argv.indexOf('--speed');
if (sp > 0) { const v = +process.argv[sp + 1], s0 = Math.hypot(...ballIn.v); ballIn = { ...ballIn, v: ballIn.v.map(x => x * v / s0) }; }
const t0 = performance.now();
const run = createLaminatedRun(station, lab, ballIn, { seed: 1, spacing: 0.01 });
// up to the first contact, then frames
run.step(run.imp.t);
const L = run.lam, times = [], F = [], ballTrack = [], P = [0, 0, 0], Q = [0, 0, 0, 1];
const C = station.centre;
const keep = () => { times.push(run.time); for (let i = 0; i < L.pieces.length; i++) { L.pose(i, P, Q); F.push(...P.map((x, k) => Math.round((x - C[k]) * PQ)), ...Q.map(x => Math.round(x * 32767))); } const b = run.ball(run.time); ballTrack.push(...b.p.map(x => +x.toFixed(5)), ...b.v.map(x => +x.toFixed(4))); };
keep();
while (run.time < duration - 1e-9) { run.step(run.time < run.imp.t + FAST_FOR ? 1 / FRAME_FAST : run.time < 0.3 ? 1 / FRAME_SLOW : 1 / 120); keep(); }
const bakeMs = performance.now() - t0, off = run.imp.t;
const Pb = [L.pieces.length];
for (const pc of L.pieces) { const n = pc.front.length / 2; Pb.push(n, 0, 1e9, pc.ply, pc.c[0], pc.c[1], ...pc.front, ...pc.back, ...(pc.times ?? new Array(n).fill(0)).map(t => t + off)); }
const Lb = [];
for (const l of run.lines) { const n = l.pts.length / 3; Lb.push(n, l.release + off, l.ply); for (let k = 0; k < n; k++) Lb.push(l.pts[k * 3], l.pts[k * 3 + 1], l.pts[k * 3 + 2] + off); }
const dir = resolve(ROOT, `web/public/data/glass/${id}`); mkdirSync(dir, { recursive: true });
const files = { 'pieces.bin': new Float32Array(Pb), 'times.bin': new Float32Array(times), 'frames.bin': Int16Array.from(F), 'lines.bin': new Float32Array(Lb) };
let bytes = 0; for (const [f, a] of Object.entries(files)) { writeFileSync(resolve(dir, f), Buffer.from(a.buffer)); bytes += a.byteLength; }
const pane = { ...run.pane, ply: 0.003 };
const meta = {
  station: id, kind: 'laminated', solver: 'Daedala glass-laminate: both plies cracked (glass network), the PVB interlayer on the cloth solver, torn past its failure strain',
  material: station.material, fps: FRAME_FAST, fpsAfter: FRAME_SLOW, fastFor: FAST_FOR, frames: times.length, duration, ballIn, ballOut: run.ballOut(), ballTrack,
  pane, centre: C, posScale: PQ, events: run.events().map(e => ({ ...e, p: e.p.map(x => +x.toFixed(5)) })), bytes, files: Object.keys(files), checks: run.checks(), bakeMs: Math.round(bakeMs), cost: run.cost(),
};
writeFileSync(resolve(dir, 'meta.json'), JSON.stringify(meta));
console.log(`${id}: ${L.pieces.length} pieces, ${times.length} frames, ${(bytes / 1e6).toFixed(2)} MB, baked in ${(bakeMs / 1000).toFixed(2)} s`);
console.log('checks', JSON.stringify(meta.checks));
