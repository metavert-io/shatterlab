// The Gauntlet's chain: the ball leaves the muzzle, flies (gravity, drag) to each station's entry plane, and that station's
// solver takes it from there and hands it back at the exit plane; the next station gets what the last one gave back. For
// each station, in order:
//   - its role's bake (tools/<role>/bake-<station>.mjs), run with the ball's state at its entry plane in
//     web/public/data/gauntlet/ball-in/<station>.json, read back from web/public/data/<role>/<station>/meta.json;
//   - else STAGE's placeholder (Daedala's fracture + Rapier, tools/stage/placeholder-sim.mjs), written to
//     web/public/data/stage/<station>/.
// The run's timeline goes to web/public/data/gauntlet/chain.json, which the page plays.
//
//   npm run gauntlet                      the chain at the Gauntlet's speed (lab.json cannon.gauntletSpeed)
//   npm run gauntlet -- --align           each station first put where the ball the ones before gave back crosses its
//                                         centre plane (scenes/stage/align.json -> lab.json), then baked: one pass
//   npm run gauntlet -- --placeholders    placeholders for every station, whatever modules exist
import { readFileSync, writeFileSync, existsSync, mkdirSync, unlinkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { ROOT } from '../daedala-dir.mjs';
import { cookPieces, piecesOf, simulate } from './placeholder-sim.mjs';
import { PLACEHOLDER } from '../../scenes/stage/placeholders.ts';
import { buildLab, readAlign, ALIGN_FILE } from '../../scenes/lab.ts';

const args = process.argv.slice(2), has = k => args.includes(k);
const LABF = ROOT + 'web/src/shared/lab.json', DATA = ROOT + 'web/public/data/';
const readLab = () => JSON.parse(readFileSync(LABF, 'utf8'));

function fly(lab, p0, v0, until, dt = 1e-4, tMax = 3) {
  const { rho, cd, g } = lab.air, B = lab.ball, k = 0.5 * rho * cd * Math.PI * (B.diameter / 2) ** 2 / B.mass;
  const acc = v => { const s = Math.hypot(...v); return [-k * s * v[0], -g - k * s * v[1], -k * s * v[2]]; };
  let p = [...p0], v = [...v0], t = 0; const path = [[...p]];
  while (!until(p, v) && t < tMax) {
    const a1 = acc(v), v1 = v, v2 = v.map((x, c) => x + a1[c] * dt / 2), a2 = acc(v2), v3 = v.map((x, c) => x + a2[c] * dt / 2), a3 = acc(v3), v4 = v.map((x, c) => x + a3[c] * dt), a4 = acc(v4);
    p = p.map((x, c) => x + dt / 6 * (v1[c] + 2 * v2[c] + 2 * v3[c] + v4[c])); v = v.map((x, c) => x + dt / 6 * (a1[c] + 2 * a2[c] + 2 * a3[c] + a4[c])); t += dt;
    if (Math.round(t / dt) % 10 === 0) path.push([...p]);
  }
  path.push([...p]);
  return { p, v, t, path };
}

// a station's bake: its role's (when its page module covers it) with the ball-in file or a speed, else STAGE's placeholder
async function bakeStation(lab, st, ballIn, { speed: shotSpeed = null, cuts } = {}) {
  const script = ROOT + `tools/${st.role.toLowerCase()}/bake-${st.id}.mjs`;
  const mod = ROOT + `web/src/${st.role.toLowerCase()}/index.js`, covered = existsSync(mod) && readFileSync(mod, 'utf8').includes(`'${st.id}'`);
  if (!has('--placeholders') && existsSync(script) && covered) {
    const argv = shotSpeed ? ['--speed', String(shotSpeed)] : ['--ball-in', DATA + `gauntlet/ball-in/${st.id}.json`];
    const r = spawnSync(process.execPath, ['--import', './tools/register.mjs', script, ...argv], { cwd: ROOT, stdio: 'inherit', env: process.env });
    if (r.status !== 0) throw new Error(`${script} failed (exit ${r.status})`);
    const data = `data/${st.role.toLowerCase()}/${st.id}/`;
    return { meta: JSON.parse(readFileSync(ROOT + 'web/public/' + data + 'meta.json', 'utf8')), source: st.role, data };
  }
  const data = `data/stage/${st.id}/`;
  if (!cuts.has(st.id)) for (const [k, v] of await cookPieces([st.id], lab)) cuts.set(k, v);
  return { meta: await simulate(lab, st, piecesOf(cuts.get(st.id), st, PLACEHOLDER[st.id]), ballIn, { outDir: ROOT + 'web/public/' + data }), source: 'placeholder', data };
}

// the single shots: the cannon fired again at each target alone, at its own speed, each in its own window after the run.
// only: the ids to bake again (the others keep their run from old, moved to their new window)
async function singleShots(lab, rows, flights, runEnd, { only = null, old = null } = {}) {
  // (lab.json station.single), each in its
  // own window of the timeline after the run: the ball arrives at the entry plane aimed to cross the centre plane at the
  // impact point (gravity), and the role's bake takes it from there
  let cursor = runEnd + 0.3;
  const singleCuts = new Map();
  for (const st of lab.stations.filter(x => x.single)) {
    const sp = st.single.speed, dxs = st.impact[0] - st.window.entry, tt = dxs / sp;
    const ballIn0 = { t: 0, p: [st.window.entry, +(st.impact[1] + 0.5 * lab.air.g * tt * tt - 0).toFixed(5), st.impact[2]], v: [sp, +(lab.air.g * tt / 2).toFixed(5), 0] };
    // (a stale ball-in file from a chain where this station was in the run would be read by some bakes)
    const stale = DATA + `gauntlet/ball-in/${st.id}.json`; if (existsSync(stale)) unlinkSync(stale);
    if (only && !only.includes(st.id) && old) {
      const o = old.stations.find(r => r.id === st.id && r.single);
      if (o) {
        const shift = cursor - o.tIn;
        rows.push({ ...o, tIn: +cursor.toFixed(6), ballIn: { ...o.ballIn, tFired: cursor } });
        for (const f of old.flights.filter(f => f.single === st.id)) flights.push({ ...f, from: f.from + shift, to: f.to + shift });
        console.log(`  ${st.id.padEnd(10)} kept       single shot at ${o.shotSpeed} m/s`);
        cursor += o.duration + 0.3; continue;
      }
    }
    const { meta, source, data } = await bakeStation(lab, st, ballIn0, { speed: sp, cuts: singleCuts });
    const ballIn = meta.ballIn ? { t: 0, p: meta.ballIn.p, v: meta.ballIn.v } : ballIn0, tIn = cursor;
    const out = meta.ballOut, vIn = Math.hypot(...ballIn.v), vOut = out ? Math.hypot(...out.v) : 0;
    rows.push({ id: st.id, role: st.role, label: st.label, material: st.material, single: true, reached: true, source, data, tIn: +tIn.toFixed(6), duration: meta.duration, ballIn: { ...ballIn, tFired: tIn }, ballOut: out, speedIn: +vIn.toFixed(3), speedOut: +vOut.toFixed(3), retention: out && !out.stopped ? +(vOut / vIn).toFixed(4) : 0, solver: meta.solver, pieces: meta.pieces, freed: meta.freed, simMs: meta.simMs, shotSpeed: sp, speedSource: st.single.source });
    // the ball coming in (40 ms) and, if it leaves, going on to the floor
    const pre = 0.04, g = lab.air.g;
    flights.push({ from: tIn - pre, to: tIn, p0: [ballIn.p[0] - ballIn.v[0] * pre, ballIn.p[1] - (ballIn.v[1] + g * pre) * pre + 0.5 * g * pre * pre, ballIn.p[2] - ballIn.v[2] * pre], v0: [ballIn.v[0], ballIn.v[1] + g * pre, ballIn.v[2]], single: st.id });
    if (out && !out.stopped) { const f = fly(lab, out.p, out.v, q => q[1] < lab.ball.diameter / 2); flights.push({ from: tIn + out.t, to: tIn + out.t + f.t, p0: out.p, v0: out.v, single: st.id }); }
    console.log(`  ${st.id.padEnd(10)} ${source.padEnd(11)} single shot at ${sp} m/s  out ${out?.stopped ? 'stopped' : vOut.toFixed(1) + ' m/s'}  ${meta.duration?.toFixed?.(2)} s run`);
    cursor = tIn + meta.duration + 0.3;
  }
  // the set pieces (BONDS's press, racking, beam, tears, wreck): baked by their role's own bakes (no ball of ours: their
  // data folder's meta.json says how long each runs), each in its own window after the single shots
  for (const st of lab.stations.filter(x => x.set)) {
    const f = ROOT + 'web/public/' + st.data + 'meta.json';
    if (!existsSync(f)) { console.log(`  ${st.id.padEnd(10)} (no data yet: ${st.data})`); continue; }
    const meta = JSON.parse(readFileSync(f, 'utf8'));
    // (one baked away from its place in lab.json, its ball setting off more than a metre off, is left out: the page does too)
    const bp = meta.ballIn?.p;
    if (bp && Math.hypot(bp[0] - st.centre[0], bp[1] - st.centre[1], bp[2] - st.centre[2]) > 1) { console.log(`  ${st.id.padEnd(10)} (baked at ${bp.join(', ')}, not at its place: left out)`); continue; }
    const pr = meta.press ?? meta.ram ?? null;
    // (a press is baked by travel: it runs its last travel at the platen's speed, the station's press.speed or 10 mm/s,
    // as web/src/bonds/press.js plays it)
    const pressSpeed = st.press?.speed ?? 0.01;
    const duration = meta.duration ?? (meta.times ? meta.times[meta.times.length - 1] : null) ?? (Array.isArray(meta.travel) ? meta.travel[meta.travel.length - 1] / pressSpeed : null) ?? (pr && pr.travel && (pr.speed ?? st.set.speed) ? pr.travel / (pr.speed ?? st.set.speed) : 1);
    const tIn = cursor;
    rows.push({ id: st.id, role: st.role, label: st.label, material: st.material, set: true, kind: st.set.kind, reached: true, source: st.role, data: st.data, tIn: +tIn.toFixed(6), duration: +duration.toFixed(4), ballIn: meta.ballIn ? { ...meta.ballIn, tFired: tIn } : null, ballOut: meta.ballOut ?? null, tHit: meta.tHit ?? meta.press?.tBurst ?? null, solver: meta.solver });
    console.log(`  ${st.id.padEnd(10)} set piece  ${duration.toFixed(2)} s`);
    cursor = tIn + duration + 0.3;
  }
}

async function chain(lab, speed, align = null) {
  const T0 = performance.now();
  mkdirSync(DATA + 'gauntlet/ball-in', { recursive: true });
  const ids = lab.stations.map(s => s.id);
  const placeholderIds = ids.filter(id => PLACEHOLDER[id]);
  let cuts = new Map(); void placeholderIds;
  const el = lab.cannon.aim;
  let p = [...lab.cannon.muzzle], v = el.map(c => c * speed), t = 0, stopped = false;
  const rows = [], flights = [];
  for (let si = 0; si < lab.stations.length; si++) {
    let st = lab.stations[si];
    if (st.single || st.set) continue;   // (single shots and set pieces after the run)
    if (align && !stopped) {
      // put this station where the ball crosses its centre plane, and write the layout before its bake reads it
      // (a clamp goes up and down its stand, from a table's lowest to the frame's top, and slides 10 cm either way on its
      // arm; the stands stay on the rail: a ball that goes elsewhere misses, or hits the stand)
      const g = fly(lab, p, v, q => q[0] >= st.centre[0] || q[1] < lab.ball.diameter / 2);
      const half = (st.target.max[1] - st.target.min[1]) / 2;
      if (st.stand.kind !== 'floor' && g.p[0] >= st.centre[0] - 1e-3 && g.p[1] > 0.3 + half && g.p[1] < 1.8) align[st.id] = [+g.p[1].toFixed(4), +Math.max(-0.1, Math.min(0.1, g.p[2])).toFixed(4)];
      writeFileSync(ALIGN_FILE, JSON.stringify({ doc: 'Each station\'s impact point (y, z) where the ball the stations before it gave back crosses its centre plane, on the last aligned chain run (npm run gauntlet -- --align). scenes/lab.ts puts the stations there.', speed, impact: align }, null, 1) + '\n');
      lab = buildLab(align); writeFileSync(LABF, JSON.stringify(lab, null, 1) + '\n'); st = lab.stations[si];
      cuts.delete(st.id);   // (moved: its cut again)
    }
    const row = { id: st.id, role: st.role, label: st.label, material: st.material, reached: false };
    rows.push(row);
    void 0;
    if (stopped) continue;
    const f = fly(lab, p, v, q => q[0] >= st.window.entry || q[1] < lab.ball.diameter / 2);
    flights.push({ from: t, to: t + f.t, path: f.path.filter((_, i) => i % 3 === 0 || i === f.path.length - 1).map(q => q.map(x => +x.toFixed(4))), p0: p, v0: v });
    if (f.p[0] < st.window.entry) { stopped = true; row.missed = 'the ball fell to the floor first'; continue; }
    const tIn = t + f.t, ballIn = { t: 0, p: f.p.map(x => +x.toFixed(5)), v: f.v.map(x => +x.toFixed(5)), tFired: +tIn.toFixed(6) };
    writeFileSync(DATA + `gauntlet/ball-in/${st.id}.json`, JSON.stringify(ballIn));
    const cutsM = cuts ?? new Map(); cuts = cutsM;
    const { meta, source, data } = await bakeStation(lab, st, ballIn, { cuts: cutsM });
    const out = meta.ballOut, vIn = Math.hypot(...ballIn.v), vOut = out ? Math.hypot(...out.v) : 0;
    Object.assign(row, { reached: true, source, data, tIn: ballIn.tFired, duration: meta.duration, ballIn, ballOut: out, speedIn: +vIn.toFixed(3), speedOut: +vOut.toFixed(3), retention: out && !out.stopped ? +(vOut / vIn).toFixed(4) : 0, solver: meta.solver, pieces: meta.pieces, freed: meta.freed, simMs: meta.simMs });
    console.log(`  ${st.id.padEnd(10)} ${source.padEnd(11)} in ${vIn.toFixed(1).padStart(5)} m/s  out ${out?.stopped ? 'stopped' : vOut.toFixed(1).padStart(5) + ' m/s'}  at ${(tIn * 1000).toFixed(1)} ms  ${meta.freed ?? '?'} of ${meta.pieces ?? '?'} pieces freed  ${meta.simMs ?? '?'} ms`);
    if (!out || out.stopped) { stopped = true; row.stoppedHere = true; continue; }
    p = out.p; v = out.v; t = tIn + out.t;
  }
  const runEnd = Math.max(...rows.filter(r => r.reached).map(r => r.tIn + r.duration));
  await singleShots(lab, rows, flights, runEnd);
  // the stations the ball never reached: their placeholder's cut, standing (the ball far off), so the page draws them whole
  for (const row of rows.filter(r => !r.reached && PLACEHOLDER[r.id])) {
    const st = lab.stations.find(s => s.id === row.id);
    if (!cuts.has(st.id)) for (const [k, v] of await cookPieces([st.id], lab)) cuts.set(k, v);
    await simulate(lab, st, piecesOf(cuts.get(st.id), st, PLACEHOLDER[st.id]), { t: 0, p: [st.window.entry, -5, 0], v: [0, 0, 0] }, { outDir: ROOT + `web/public/data/stage/${st.id}/`, duration: 0.002 });
    row.data = `data/stage/${st.id}/`; row.source = 'placeholder';
  }
  // after the last station (or where it stopped), the ball's flight to the floor
  if (!stopped) { const f = fly(lab, p, v, q => q[1] < lab.ball.diameter / 2); flights.push({ from: t, to: t + f.t, path: f.path.filter((_, i) => i % 3 === 0).map(q => q.map(x => +x.toFixed(4))), p0: p, v0: v, last: true }); }
  const end = Math.max(...rows.filter(r => r.reached).map(r => r.tIn + r.duration));
  // (rows in the layout's order)
  rows.sort((a, b) => lab.stations.findIndex(x => x.id === a.id) - lab.stations.findIndex(x => x.id === b.id));
  flights.sort((a, b) => a.from - b.from);
  const c = { speed, stations: rows, flights, runEnd: +runEnd.toFixed(5), singles: rows.filter(r => r.single).map(r => r.id), end: +end.toFixed(5), stopped: rows.find(r => r.stoppedHere)?.id ?? null, ms: Math.round(performance.now() - T0) };
  writeFileSync(DATA + 'gauntlet/chain.json', JSON.stringify(c));
  return c;
}

const speed = args.includes('--speed') ? +args[args.indexOf('--speed') + 1] : readLab().cannon.gauntletSpeed;
let c;
if (has('--singles')) {
  // the run as it was (chain.json), the single shots fired again (all, or --only a,b) after it
  const old = JSON.parse(readFileSync(DATA + 'gauntlet/chain.json', 'utf8')), lab = readLab(), T0 = performance.now();
  const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null;
  const rows = old.stations.filter(r => !r.single && !r.set), flights = old.flights.filter(f => !f.single);
  const runEnd = Math.max(...rows.filter(r => r.reached).map(r => r.tIn + r.duration));
  await singleShots(lab, rows, flights, runEnd, { only, old });
  rows.sort((a, b) => lab.stations.findIndex(x => x.id === a.id) - lab.stations.findIndex(x => x.id === b.id)); flights.sort((a, b) => a.from - b.from);
  const end = Math.max(...rows.filter(r => r.reached).map(r => r.tIn + r.duration));
  c = { ...old, stations: rows, flights, runEnd: +runEnd.toFixed(5), singles: rows.filter(r => r.single).map(r => r.id), end: +end.toFixed(5), ms: Math.round(performance.now() - T0) };
  writeFileSync(DATA + 'gauntlet/chain.json', JSON.stringify(c));
} else c = await chain(readLab(), speed, has('--align') ? {} : null);
console.log(`chain: ${c.stations.filter(r => r.reached).length} stations reached${c.stopped ? `, stopped at ${c.stopped}` : ''}, end ${(c.end * 1000).toFixed(0)} ms, ${c.ms} ms to bake`);
