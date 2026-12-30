// SOLIDS' dust chips counted over the run: at every millisecond of the Gauntlet's time, how many chips each baked station
// has drawn (thrown and not yet gone) and in the air (thrown and not yet landed), and the sum over all SOLIDS stations at
// once (each at its own time from data/gauntlet/chain.json; a station not in the chain counted from its own t = 0). A shot
// sees at most these stations, so the sum bounds what any shot has in view. The limit: under 3,000 drawn at once.
// And each station's chips each their own (dust3): turned every way (the spread of their long axes: the largest eigenvalue
// of the mean of a a^T, 1/3 for turns at random, 1 for all one way; under 0.5 passes) or, wood, along the grain (the
// mean |a . grain| at least 0.9); a bake without dust3 drew them all one shape turned one way, and fails. Also counted:
// the most chips thrown in any one millisecond (all of them at once is a pop). And no chip bigger than the bake's rule
// allows: at most one grid cell of material (its size, the cube root of its volume, at most dx).
//   node tools/solids/dust-check.mjs [--data web/public/data] [--json]
import { readFileSync, existsSync } from 'node:fs';

export const DUST_LIMIT = 3000;
const IDS = ['plate', 'ice', 'wood-side', 'wood-end', 'brick', 'concrete'];
const f32 = f => { const b = readFileSync(f); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); };

export function checkDust(dataDir) {
  const chain = existsSync(`${dataDir}/gauntlet/chain.json`) ? JSON.parse(readFileSync(`${dataDir}/gauntlet/chain.json`, 'utf8')) : null;
  const st = [];
  for (const id of IDS) {
    const dir = `${dataDir}/solids/${id}`;
    if (!existsSync(`${dir}/meta.json`)) continue;
    const m = JSON.parse(readFileSync(`${dir}/meta.json`, 'utf8')), d = f32(`${dir}/dust`), d2 = f32(`${dir}/dust2`), n = d.length / 8;
    const tIn = chain?.stations.find(s => s.id === id)?.tIn ?? 0;
    let big = 0; for (let j = 0; j < n; j++) big = Math.max(big, d[j * 8 + 7]);
    st.push({ id, tIn, n, biggest: +(big * 1000).toFixed(3), cell: +(m.dx * 1000).toFixed(3), withinCell: big <= m.dx * (1 + 1e-6), turn: chipTurns(dir, n, m.grainAxis), burst: burstOf(Array.from({ length: n }, (_, j) => d[j * 8 + 3])), t0: Array.from({ length: n }, (_, j) => d[j * 8 + 3]), land: Array.from({ length: n }, (_, j) => d2[j * 4 + 1]), end: Array.from({ length: n }, (_, j) => d2[j * 4 + 3]), duration: m.duration });
  }
  const T1 = Math.max(0, ...st.map(s => s.tIn + s.duration)), out = { chips: Object.fromEntries(st.map(s => [s.id, s.n])), perStation: {}, worstSum: 0, worstAt: 0, worstAirborne: 0 };
  for (const s of st) out.perStation[s.id] = { drawn: 0, airborne: 0 };
  for (let T = 0; T <= T1; T += 0.001) {
    let sum = 0, air = 0;
    for (const s of st) {
      const t = T - s.tIn; if (t < 0) continue;
      let dn = 0, an = 0; for (let j = 0; j < s.n; j++) if (s.t0[j] <= t && t < s.end[j]) { dn++; if (t < s.land[j]) an++; }
      const P = out.perStation[s.id]; P.drawn = Math.max(P.drawn, dn); P.airborne = Math.max(P.airborne, an);
      sum += dn; air += an;
    }
    if (sum > out.worstSum) { out.worstSum = sum; out.worstAt = +T.toFixed(3); }
    out.worstAirborne = Math.max(out.worstAirborne, air);
  }
  out.turns = Object.fromEntries(st.map(s => [s.id, { ...s.turn, burst: s.burst }]));
  out.sizes = Object.fromEntries(st.map(s => [s.id, { biggestMm: s.biggest, cellMm: s.cell }]));
  out.withinCell = st.every(s => s.withinCell);
  out.turnsOk = st.every(s => s.turn.ok);
  out.ok = out.worstSum < DUST_LIMIT && out.turnsOk && out.withinCell;
  return out;
}

// (the long axes, R(rv) x, of a station's chips: their spread, or wood's alignment with the grain)
function chipTurns(dir, n, grain) {
  if (!n) return { ok: true, chips: 0 };
  if (!existsSync(`${dir}/dust3`)) return { ok: false, chips: n, spread: 1, why: 'no dust3: every chip one shape turned one way' };
  const d3 = f32(`${dir}/dust3`), T = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  let along = 0;
  for (let j = 0; j < n; j++) {
    const rv = [d3[j * 8], d3[j * 8 + 1], d3[j * 8 + 2]], th = Math.hypot(...rv), k = th > 1e-9 ? rv.map(x => x / th) : [1, 0, 0], c = Math.cos(th), s = Math.sin(th);
    // (x turned by Rodrigues: x c + (k x x) s + k (k . x)(1 - c))
    const a = [c + k[0] * k[0] * (1 - c), k[2] * s + k[1] * k[0] * (1 - c), -k[1] * s + k[2] * k[0] * (1 - c)];
    for (let r = 0; r < 3; r++) for (let q = 0; q < 3; q++) T[r * 3 + q] += a[r] * a[q] / n;
    if (grain) along += Math.abs(a[0] * grain[0] + a[1] * grain[1] + a[2] * grain[2]) / Math.hypot(...grain) / n;
  }
  // (the largest eigenvalue of the symmetric T, by power iteration)
  let v = [0.6, 0.7, 0.4];
  for (let it = 0; it < 100; it++) { const w = [0, 1, 2].map(r => T[r * 3] * v[0] + T[r * 3 + 1] * v[1] + T[r * 3 + 2] * v[2]), l = Math.hypot(...w) || 1; v = w.map(x => x / l); }
  const spread = [0, 1, 2].reduce((acc, r) => acc + v[r] * (T[r * 3] * v[0] + T[r * 3 + 1] * v[1] + T[r * 3 + 2] * v[2]), 0);
  return grain ? { ok: along >= 0.9, chips: n, spread: +spread.toFixed(3), alongGrain: +along.toFixed(3) } : { ok: spread < 0.5, chips: n, spread: +spread.toFixed(3) };
}

// (the most chips thrown in any one millisecond)
function burstOf(t0) { const c = new Map(); for (const t of t0) { const k = Math.floor(t * 1000); c.set(k, (c.get(k) ?? 0) + 1); } return Math.max(0, ...c.values()); }

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2), i = a.indexOf('--data'), dir = i >= 0 ? a[i + 1] : new URL('../../web/public/data', import.meta.url).pathname;
  const r = checkDust(dir);
  console.log(a.includes('--json') ? JSON.stringify(r) : `chips ${JSON.stringify(r.chips)}; most drawn at once per station ${JSON.stringify(r.perStation)}; all SOLIDS stations together at most ${r.worstSum} drawn (at T = ${r.worstAt} s), ${r.worstAirborne} in the air: ${r.worstSum < DUST_LIMIT ? 'under' : 'OVER'} ${DUST_LIMIT}; each their own: ${r.turnsOk ? 'yes' : 'NO'} ${JSON.stringify(r.turns)}; none over a grid cell: ${r.withinCell ? 'yes' : 'NO'} ${JSON.stringify(r.sizes)}`);
  process.exit(r.ok ? 0 : 1);
}
