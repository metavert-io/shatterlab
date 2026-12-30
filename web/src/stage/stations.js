// The Gauntlet's stations in the page: for each, its solver role's module when it has landed (web/src/<role>/index.js
// exporting `stations`, found here with import.meta.glob) and its baked data is there, else STAGE's placeholder; and the
// ball through the whole run, from the chain (data/gauntlet/chain.json): its free flights between the stations
// (gravity and drag) and, inside each station's window, what that station's solver says.
import { placeholderStation } from './placeholder.js';
import { fly } from '../shared/lab.js';

const roleModules = import.meta.glob(['../*/index.js', '!../stage/**', '!../shared/**']);

export async function loadStations(ctx, chain) {
  // the role modules there are, and the stations each covers
  const byId = new Map();
  for (const [path, load] of Object.entries(roleModules)) {
    try { const m = await load(); for (const s of m.stations ?? []) for (const id of s.ids ?? []) byId.set(id, s); }
    catch (e) { console.warn(`[stations] ${path} did not load: ${e.message}`); }
  }
  const out = new Map(), skip = new Set((new URLSearchParams(location.search).get('skip') ?? '').split(',').filter(Boolean));
  for (const st of ctx.lab.stations) {
    if (skip.has(st.id)) continue;   // (?skip=id,...: leave stations out, to measure what each costs)
    const row = chain.stations.find(r => r.id === st.id);
    const mod = byId.get(st.id), roleData = st.data ?? `data/${st.role.toLowerCase()}/${st.id}/`;
    let inst = null, source = 'placeholder', note = '';
    // (a set piece whose run is not baked yet is left out, not loaded: its module would fail on what is not there)
    if (st.set) {
      const meta = await fetch(roleData + 'meta.json').then(r => (r.ok && (r.headers.get('content-type') ?? '').includes('json') ? r.json() : null)).catch(() => null);
      if (!meta) { console.warn(`[stations] ${st.id}: no run baked yet (${roleData}): left out`); continue; }
      // (and one baked somewhere else: its ball sets off more than a metre from the station's place in lab.json)
      const off = bakedElsewhere(meta, st);
      if (off) { console.warn(`[stations] ${st.id}: its run was baked at ${off.map(x => x.toFixed(2)).join(', ')}, not at its place in lab.json: left out`); continue; }
    }
    ctx.status?.(`Loading ${st.label ?? st.id}…`);
    if (mod && (!row || row.source !== 'placeholder')) {
      // (a module may load its run in warm(): awaited here, before the tour is planned from its events)
      try { inst = await mod.create({ ...ctx, station: st, mode: 'baked', dataUrl: row?.data ?? roleData, quality: 'film' }, {}); await inst.warm?.(ctx.renderer, ctx.camera); source = st.role; }
      catch (e) { inst = null; note = `${st.role}'s module could not load its run (${e.message}): the placeholder stands in`; console.warn(`[stations] ${st.id}: ${note}`); }
    }
    if (!inst) {
      try { inst = await placeholderStation.create({ ...ctx, station: st, mode: 'baked', dataUrl: `data/stage/${st.id}/` }, {}); }
      catch (e) { console.warn(`[stations] ${st.id}: no placeholder data (${e.message})`); continue; }
    }
    // (three.js r187 uploads an attribute whose usage is DynamicDrawUsage again on every frame, changed or not: a baked
    // run's geometry changes only when its module says so (needsUpdate, a version), so it goes up only then)
    inst.group.traverse(o => { const g = o.geometry; if (!g?.attributes) return; for (const a of Object.values(g.attributes)) if (a.usage === ctx.THREE.DynamicDrawUsage) a.setUsage(ctx.THREE.StaticDrawUsage); });
    // ?noshadow=<role>,...: a role's meshes cast no shadow (set once here, before they are warmed; for measuring)
    const noShadow = (new URLSearchParams(location.search).get('noshadow') ?? '').split(',');
    if (noShadow.includes(st.role) || noShadow.includes(st.id)) inst.group.traverse(o => { if (o.isMesh) o.castShadow = false; });
    ctx.scene.add(inst.group);
    out.set(st.id, { inst, source, note, row, station: st, solver: source === 'placeholder' ? placeholderStation.solver : (mod.solver ?? st.role), module: source === 'placeholder' ? placeholderStation : mod });
  }
  return out;
}

// the ball at the run's time T (s since the firing): { p, v }. The timeline is segments in order: free flights (from the
// chain: the run's between its stations, a single shot's coming in and going on), each station's own window (its solver
// has the ball), and between them the ball at rest where the last one left it (a ball stopped in a target, or on the
// floor). The single shots come after the run on the same timeline, each in its own window.
// a set piece's run baked away from its place in lab.json (its ball's start more than a metre off): that place, or null
export function bakedElsewhere(meta, st) {
  const p = meta?.ballIn?.p;
  return p && Math.hypot(p[0] - st.centre[0], p[1] - st.centre[1], p[2] - st.centre[2]) > 1 ? p : null;
}

export function ballPath(lab, chain, stations) {
  const held = new Map();
  const flightAt = (f, T) => {
    // integrated on from the last time asked for (or from its start, when asked for an earlier time)
    const target = Math.min(T, f.to) - f.from;
    let h = held.get(f);
    if (!h || target < h.t) h = { t: 0, p: [...f.p0], v: [...f.v0] };
    if (target > h.t) { const r = fly(h.p, h.v, () => false, 2e-4, target - h.t); h = { t: h.t + r.t, p: r.p, v: r.v }; }
    held.set(f, h);
    return h;
  };
  const seg = [];
  for (const f of chain.flights) seg.push({ from: f.from, to: f.to, at: T => { const r = flightAt(f, T); return { p: r.p.map((x, c) => (c === 1 ? Math.max(x, lab.ball.diameter / 2) : x)), v: r.v }; } });
  for (const r of chain.stations.filter(x => x.reached && (!x.set || x.ballIn))) {
    const s = stations.get(r.id), out = r.ballOut, end = r.tIn + (out && !out.stopped ? out.t : r.duration);
    if (typeof s?.inst.ball !== 'function') continue;
    seg.push({ from: r.tIn, to: end, at: T => s?.inst.ball(Math.min(T, end - 1e-6) - r.tIn) ?? (out ? { p: out.p, v: [0, 0, 0] } : null) });
  }
  seg.sort((a, b) => a.from - b.from);
  const rest = new Map();
  return T => {
    if (T < 0 || !seg.length) return { p: [...lab.cannon.muzzle], v: [0, 0, 0] };
    let k = 0; while (k + 1 < seg.length && seg[k + 1].from <= T) k++;
    const g = seg[k];
    if (T <= g.to) return g.at(T) ?? { p: [...lab.cannon.muzzle], v: [0, 0, 0] };
    // past it, before the next: at rest where it left the ball (on the floor if it was falling)
    if (!rest.has(g)) { const b = g.at(g.to); rest.set(g, b ? { p: [b.p[0], Math.max(b.p[1], lab.ball.diameter / 2), b.p[2]], v: [0, 0, 0] } : null); }
    return rest.get(g) ?? { p: [...lab.cannon.muzzle], v: [0, 0, 0] };
  };
}
