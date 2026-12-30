// SOLIDS' page module (README "The contract"): the porcelain plate, the ice slab, the pine board side-on, the oak board
// end-on, the clay brick and the concrete paver, baked (pose(t), data from tools/solids/bake-*.mjs) or live (step(dt): the
// same solver on the page's GPU at a coarser cell). create() is synchronous; data and GPU buffers load in warm().
import { loadBaked, createBaked, restBox } from './baked.js';
import { solidMaps } from './looks.js';
import { createLive } from './live.js';
import { TARGETS } from './targets.js';
import { stationById, lab } from '../shared/lab.js';

export const SOLVER = 'Elastoplastic MPM with phase-field damage (CD-MPM, AnisoMPM): cracks from measured strengths and fracture energies; then rigid bodies';
// the stations this module covers (by id, as lab.json names them) and what each is
export const IDS = ['plate', 'ice', 'wood-side', 'wood-end', 'brick', 'concrete'];
const LABEL = { 'plate': 'porcelain', 'ice': 'ice', 'wood-side': 'pine, side-on', 'wood-end': 'oak, end-on', 'brick': 'wet clay', 'concrete': 'concrete' };

export const stations = IDS.map(id => ({ ids: [id], solver: `${SOLVER} (${LABEL[id]})`, create: (ctx, params) => createSolidStation(ctx, params, id) }));

// what a station's broken faces need beyond its look: the plate's depth below its skin (its target's shape, for the glaze's
// band), the ice's crushed zone where the ball strikes (radius chosen: 0.6 of the ball's diameter, from photographs of
// ice struck by a ball: a white crushed zone about the ball's size round the hole)
function extras(id, d) {
  const st = stationById(id), C = st.centre;
  if (id === 'plate') { const sdf = TARGETS.plate().sdf; return { depthOf: (x, y, z) => -sdf(x - C[0], y - C[1], z - C[2]) }; }
  if (id === 'ice') {
    const b = d.meta.ballFree, l = Math.hypot(...b.v), R = lab.ball.diameter / 2;
    return { crush: { at: b.p.map((x, c) => x + b.v[c] / l * R), radius: 0.6 * lab.ball.diameter } };
  }
  return {};
}

export function createSolidStation(ctx, params = {}, id) {
  const { THREE } = ctx;
  if (ctx.mode === 'live') return createLive(ctx, params, id);
  let tgt = null;
  const inst = {
    group: new THREE.Group(), duration: 1.2, fps: 10000, ballOut: null,
    pose(t) { tgt?.pose(t); },
    ball(t) {
      if (!tgt) return null;
      // (handed back to the page once it has crossed the exit plane)
      if (inst.ballOut && !inst.ballOut.stopped && t > inst.ballOut.t) return null;
      return tgt.ball(t);
    },
    events(t0, t1) { const lo = Math.min(t0, t1), hi = Math.max(t0, t1); return tgt ? tgt.events(lo, hi) : []; },
    async warm(renderer, camera) {
      if (!tgt) {
        const base = ctx.dataUrl.endsWith('/') ? ctx.dataUrl : ctx.dataUrl + '/';
        const d = await loadBaked(url => fetch(url).then(r => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.arrayBuffer(); }), base);
        // (its photographed materials, when fetched: tools/fetch-assets.mjs --role SOLIDS)
        const maps = await solidMaps(THREE, id, restBox(d)).catch(() => null);
        tgt = createBaked(THREE, d, { maps, ...extras(id, d) });
        // (what is polished, porcelain's glaze and the ice, reflects the lab it stands in: stage/probes.js; none with
        // ?noprobes)
        if (id === 'plate' || id === 'ice') for (const mt of tgt.materials) ctx.probes?.apply(mt);
        inst.duration = tgt.duration; inst.fps = tgt.fps; inst.ballOut = tgt.ballOut;
        inst.group.add(tgt.group);
        // (every state it shows, compiled now: intact, cracking, in pieces)
        for (const t of [-1, d.meta.tContact + (d.meta.frameTimes ? d.meta.frameTimes[1] / 2 : 0.5 / d.meta.fps), d.meta.tHandoff + 0.01]) { tgt.pose(t); await renderer.compileAsync(inst.group, camera, ctx.scene); }
        tgt.pose(-1);
      }
      await renderer.compileAsync(inst.group, camera, ctx.scene);
    },
    stats() { return tgt ? tgt.stats() : { ms: 0, pieces: 0, particles: 0, triangles: 0 }; },
    dispose() { tgt?.dispose(); },
  };
  return inst;
}
