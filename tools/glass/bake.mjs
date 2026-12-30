// The glass stations' bakes: the run from web/src/glass/run.js taken to its end with every piece's segments kept, written
// to web/public/data/glass/<station>/ as meta.json (the contract's fields, the checks, the ball) and three binaries
// (Float32, little-endian):
//   pieces.bin    per piece: n, born, died, held, cu, cv, front (2n), back (2n), times (n)   (polygons about the centroid)
//   segments.bin  per segment, 21 floats: piece, t0, kind (0 flight, 1 slide, 2 rest), p (3), v (3), q (4), w (3), qTo (4), dur
//   lines.bin     per crack line: n, release, kind (0 radial, 1 branch, 2 ring, 3 cone, 4 dice), then (u, v, t) x n
// With rigid bodies (the default: Rapier, glass-rigid; --exact for the old exact flights), the pieces' motion is kept as
// frames instead of segments, and only where a piece moved:
//   times.bin     Float32: each kept frame's time (1,000 a second for the first 0.1 s from contact, then 240 to 0.3 s,
//                 then 120; tempered 120 and 30)
//   tracks.bin    Int32: per piece, its number of records, then the frames they are in
//   poses.bin     Int16: per record, p (3) in units of 0.1 mm from the station's centre, q (4) x 32767
// All times from the ball at the entry plane (the contract's t = 0). The crack network grows event by event (each tip at
// most 1.5 mm, about a microsecond at the terminal speed: over a million steps a second); contacts are found at 4,000
// steps a second and every pose between them is exact, so the page can show any time at any rate.
//   node --import ./tools/register.mjs tools/glass/bake-<station>.mjs
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT } from '../daedala-dir.mjs';
import { createRun, ballInOf, loadRapier } from '../../web/src/glass/run.js';

const KIND = { radial: 0, branch: 1, ring: 2, cone: 3, dice: 4 };

export async function bakeGlass(id, { kind, duration, seed = 1 } = {}) {
  const lab = JSON.parse(readFileSync(resolve(ROOT, 'web/src/shared/lab.json'), 'utf8'));
  const station = lab.stations.find(s => s.id === id);
  const inFile = resolve(ROOT, `web/public/data/gauntlet/ball-in/${id}.json`);
  const ballIn = existsSync(inFile) ? JSON.parse(readFileSync(inFile, 'utf8')) : ballInOf(station, lab);
  const t0 = performance.now();
  const exact = process.argv.includes('--exact');
  const run = createRun(station, lab, ballIn, { kind, record: true, seed, rapier: exact ? null : await loadRapier() });
  run.runTo(duration, 0.004);
  const bakeMs = performance.now() - t0;
  const S = run.shards, off = run.imp.t;
  // pieces
  const P = [S.pieces.length];
  for (const pc of S.pieces) {
    const n = pc.front.length / 2;
    P.push(n, pc.born + off, Number.isFinite(pc.died) ? pc.died + off : 1e9, pc.held ? 1 : 0, pc.c[0], pc.c[1], ...pc.front, ...pc.back, ...(pc.times ?? new Array(n).fill(0)).map(t => t + off));
  }
  const Sg = [];
  if (!S.rigid) for (const s of S.segments) Sg.push(s.i, s.t0 + off, s.kind, ...s.p, ...s.v, ...s.q, ...s.w, ...(s.qTo ?? [0, 0, 0, 1]), s.dur ?? 0);
  // rigid: tracks of kept frames (positions about the station's centre, 0.1 mm a unit)
  const C = station.centre, PQ = 1e4, TR = [S.pieces.length], PO = [];
  let records = 0;
  if (S.rigid) for (let i = 0; i < S.pieces.length; i++) {
    const tr = S.tracks[i] ?? { f: [], p: [] }; TR.push(tr.f.length); for (const f of tr.f) TR.push(f);
    for (let k = 0; k < tr.f.length; k++) { const a = k * 7; PO.push(...[0, 1, 2].map(j => Math.round((tr.p[a + j] - C[j]) * PQ)), ...[3, 4, 5, 6].map(j => Math.round(tr.p[a + j] * 32767))); }
    records += tr.f.length;
  }
  const Ln = [];
  for (const l of run.lines) { const n = l.pts.length / 3; Ln.push(n, l.release + off, KIND[l.kind] ?? 0); for (let k = 0; k < n; k++) Ln.push(l.pts[k * 3], l.pts[k * 3 + 1], l.pts[k * 3 + 2] + off); }
  const dir = resolve(ROOT, `web/public/data/glass/${id}`); mkdirSync(dir, { recursive: true });
  const files = S.rigid
    ? { 'pieces.bin': new Float32Array(P), 'times.bin': new Float32Array(S.frameTimes.map(t => t + off)), 'tracks.bin': Int32Array.from(TR), 'poses.bin': Int16Array.from(PO), 'lines.bin': new Float32Array(Ln) }
    : { 'pieces.bin': new Float32Array(P), 'segments.bin': new Float32Array(Sg), 'lines.bin': new Float32Array(Ln) };
  let bytes = 0; for (const [f, a] of Object.entries(files)) { writeFileSync(resolve(dir, f), Buffer.from(a.buffer)); bytes += a.byteLength; }
  const fr = run.fracture, events = run.events().filter(e => e.t <= duration).sort((a, b) => a.t - b.t).map(e => ({ ...e, p: e.p.map(x => +x.toFixed(5)), t: +e.t.toFixed(7), piece: undefined }));
  const meta = {
    station: id, kind, solver: kind === 'tempered' ? 'Daedala glass: tempered dicing (stored stress, front at 1,466 m/s), glass-shards' : 'Daedala glass: crack network (cone, radial, branching, concentric at 1,510 m/s), glass-shards',
    material: station.material, fps: S.rigid ? 1000 : 4000, crackFps: 1e6, continuous: !S.rigid, frames: S.rigid ? S.frameTimes.length : Math.round(duration * 4000), duration,
    ballIn, ballOut: run.ballOut(), ball: { tImp: run.imp.t, pImp: run.imp.p, vImp: run.imp.v, vAfter: run.launch.ball, radius: lab.ball.diameter / 2 },
    pane: { ...run.pane, impact: [run.imp.u, run.imp.vv] }, cone: fr.cone ?? null, impactLocal: fr.impact,
    rigid: !!S.rigid, centre: C, posScale: PQ, keep: S.rigid ? (kind === 'tempered' ? { fast: 1000, fastFor: 0.1, mid: 120, midFor: 0.3, slow: 30 } : { fast: 1000, fastFor: 0.1, mid: 240, midFor: 0.3, slow: 120 }) : null,
    counts: { pieces: S.pieces.length, segments: S.rigid ? 0 : S.segments.length, records, frames: S.rigid ? S.frameTimes.length : 0, lines: run.lines.length, hits: run.events().filter(e => e.kind === 'hit').length, splits: run.events().filter(e => e.kind === 'split').length, settled: S.rigid ? S.pieces.filter(p => p.settled).length : 0, gone: S.pieces.filter(p => Number.isFinite(p.died) && !(p.died === Infinity)).length },
    events, bytes: bytes, files: Object.keys(files), checks: run.checks(), bakeMs: Math.round(bakeMs), cost: run.cost,
  };
  writeFileSync(resolve(dir, 'meta.json'), JSON.stringify(meta));
  console.log(`${id}: ${S.pieces.length} pieces, ${S.rigid ? records + ' records in ' + S.frameTimes.length + ' frames (rigid)' : S.segments.length + ' segments'}, ${run.lines.length} crack lines, ${(bytes / 1e6).toFixed(2)} MB, baked in ${(bakeMs / 1000).toFixed(2)} s`);
  console.log('checks', JSON.stringify(meta.checks));
  return meta;
}
