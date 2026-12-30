// The glass stations on the page: the pane, its pieces (one draw for all of them, each placed from a float texture), the
// cracks drawn as far as the front has run, and the dust, for a baked run (pose(t) at any time) or a live one (step(dt)).
import { pieceGeometry, pieceTransforms, glassPieceMaterial, glassPaneMaterial, crackFaces, crackLines, glassDust, studioEnvironment, envScale, glassSurfaceMap } from 'daedala/nodes/broken-glass';

let STUDIO = null, LAB = null;   // the glass's own studio (when the page gives none); the lab's photographed one, loaded
// the lab's shared loader (web/src/shared/assets.js), when this tree has it
const SHARED = import.meta.env ? import.meta.glob('../shared/assets.js') : {};   // (Vite's; none in node: the bakes, the checks)
// The environment the glass reflects and refracts, and the scale its cracks' mirrors take under it (so they glint as
// strongly as under the glass's own softboxes): the lab's studio HDRI (STAGE's: Poly Haven's monochrome_studio_02, its
// walls dimmed so glass reflects the strip softboxes against black; prefiltered, the scene's environment), else an
// environment the page gives (ctx.env, or the scene's), else the glass's own softboxes.
export async function loadGlassEnvironment(ctx) {
  if (ctx.ownStudio) return null;   // (a preview's comparison: the glass's own softboxes)
  if (LAB) return LAB;
  const load = SHARED['../shared/assets.js'];
  if (!load || !ctx.renderer) return null;
  try {
    const A = await load(), env = await A.studioEnvironment(ctx.THREE, ctx.renderer);
    if (!env) return null;
    // (the scale from the image itself, dimmed as the loader dims it: its brightest lights against the softboxes')
    let scale = 1;
    try {
      const { HDRLoader } = await import('three/addons/loaders/HDRLoader.js');
      const img = await new HDRLoader().setDataType(ctx.THREE.FloatType).loadAsync((import.meta.env?.BASE_URL ?? '/') + 'assets/hdri/studio.hdr');
      const d = img.image.data; for (let i = 0; i < d.length; i += 4) { const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2], k = l >= 1.5 ? 1 : 0.08 + 0.92 * Math.max(0, (l - 0.75) / 0.75); d[i] *= k; d[i + 1] *= k; d[i + 2] *= k; }
      img.mapping = ctx.THREE.EquirectangularReflectionMapping; scale = envScale(ctx.THREE, img); img.dispose();
    } catch { scale = 1; }
    LAB = { env, scale };
    return LAB;
  } catch { return null; }
}
// a photographed material's maps from the lab's loader (tools/assets/*.json, fetched by tools/fetch-assets.mjs), put on a
// material: colour, normal, and ambient occlusion, roughness and metalness from the packed ORM map; nothing (the material
// keeps its own look) when the maps were not fetched
export async function labMaterial(ctx, material, name, { repeat = [1, 1], tint, colorMap = true, roughnessMap = true } = {}) {
  const load = SHARED['../shared/assets.js']; if (!load) return false;
  try {
    const m = await (await load()).materialMaps(ctx.THREE, name, { repeat });
    if (!m?.ok) return false;
    if (colorMap) material.map = m.map;   // (colorMap false: only the surface's relief and roughness, under the material's own colour)
    material.normalMap = m.normalMap;
    if (m.orm) {
      material.aoMap = m.orm;
      if (roughnessMap) { material.roughnessMap = m.orm; material.roughness = 1; }   // (roughnessMap false: the material's own roughness)
      if (colorMap) { material.metalnessMap = m.orm; material.metalness = 1; }
    }
    if (tint) material.color = new ctx.THREE.Color(...tint);
    material.needsUpdate = true;
    return true;
  } catch { return false; }
}
export function glassEnvironment(ctx) {
  const T = ctx.THREE;
  if (LAB && !ctx.ownStudio) return LAB.env;
  const e = ctx.env ?? ctx.scene?.environment;
  if (e?.isTexture && (e.isPMREMTexture || (e.mapping === T.EquirectangularReflectionMapping && e.image?.data))) return e;
  return (STUDIO ??= studioEnvironment(T));
}
// The lab's own reflection nearest p (STAGE's probes, stage/probes.js: a prefiltered cube of the set from there), once the
// page has captured them (null before, or with ?noprobes). The glass's materials take the probes through
// ctx.probes.apply (queued until the capture); the cracks' mirrors are moved onto the nearest one after it (useProbes).
export function probeEnvironment(ctx, p) { try { return ctx.probes?.nearest(p) ?? null; } catch { return null; } }
// the cracks' mirrors under a probe, and the pieces' fracture edges (chosen, by eye against the photographed studio's
// glints: the lab's lights as a probe sees them are dimmer than the photograph's strip softboxes, and at 1 the cracks and
// the shards in flight lost their glints; only the edges and the mirrors, not the pieces' faces, which under brighter
// reflections turned into white cards)
export const PROBE_CRACK_SCALE = 8, PROBE_EDGE_SCALE = 4;
export const glassEnvScale = (ctx, env) => (LAB && env === LAB.env && !ctx.ownStudio ? LAB.scale : env?.isPMREMTexture ? 1 : envScale(ctx.THREE, env));
import { shardPlayer, fromBasis } from 'daedala/solvers/glass-shards';
import { glassRandom } from 'daedala/solvers/glass-cracks';

const KINDS = ['radial', 'branch', 'ring', 'cone', 'dice'];

// a baked run's files -> { meta, pieces, segments, lines }
export async function loadBaked(dataUrl) {
  const get = async f => { const r = await fetch(dataUrl + f); if (!r.ok) throw new Error(`${dataUrl}${f}: ${r.status}`); return r; };
  const meta = await (await get('meta.json')).json();
  const [P, S, L] = await Promise.all(['pieces.bin', 'segments.bin', 'lines.bin'].map(async f => new Float32Array(await (await get(f)).arrayBuffer())));
  const pieces = []; let k = 1;
  for (let i = 0; i < P[0]; i++) {
    const n = P[k], pc = { born: P[k + 1], died: P[k + 2], held: !!P[k + 3], c: [P[k + 4], P[k + 5]] }; k += 6;
    pc.front = Array.from(P.subarray(k, k + 2 * n)); k += 2 * n; pc.back = Array.from(P.subarray(k, k + 2 * n)); k += 2 * n; pc.times = Array.from(P.subarray(k, k + n)); k += n;
    pieces.push(pc);
  }
  const segments = [];
  for (let j = 0; j < S.length; j += 21) segments.push({ i: S[j], t0: S[j + 1], kind: S[j + 2], p: [S[j + 3], S[j + 4], S[j + 5]], v: [S[j + 6], S[j + 7], S[j + 8]], q: [S[j + 9], S[j + 10], S[j + 11], S[j + 12]], w: [S[j + 13], S[j + 14], S[j + 15]], qTo: [S[j + 16], S[j + 17], S[j + 18], S[j + 19]], dur: S[j + 20] });
  const lines = []; k = 0;
  while (k < L.length) { const n = L[k], l = { release: L[k + 1], kind: KINDS[L[k + 2]] }; k += 3; l.pts = Array.from(L.subarray(k, k + 3 * n)); k += 3 * n; lines.push(l); }
  for (const l of lines) if (l.kind === 'cone' && meta.cone) l.cone = { ...meta.cone, c: meta.impactLocal };
  return { meta, pieces, segments, lines };
}

// the dust a break throws, from its events (the same for a bake and a live shot of the same run): the crushed cone ahead
// of the ball and spray back off the struck face; a puff where a shard snaps; specks where tempered fragments land
export function dustFrom(events, { seed = 3, ballV = [60, 0, 0] } = {}) {
  const rnd = glassRandom(seed), out = [];
  const sp = s => [(rnd() - 0.5) * s, (rnd() - 0.5) * s, (rnd() - 0.5) * s];
  for (const e of events) {
    if (e.kind === 'shatter' || (e.kind === 'hit' && /steel/.test(e.material))) {
      // the crushed cone goes out ahead of the ball in a narrow cone; a little sprays back off the struck face
      const n = e.kind === 'hit' ? 500 : 300, vb = Math.hypot(...ballV);
      for (let i = 0; i < n; i++) {
        const back = rnd() < 0.2, k = 0.3 + rnd() * (back ? 0.25 : 0.9), d = sp(1), th = rnd() * Math.PI * 2, rr = Math.sqrt(rnd()) * (back ? 0.5 : 0.22);
        const v = back ? [-vb * k * 0.3, Math.sin(th) * rr * vb * k, Math.cos(th) * rr * vb * k] : [ballV[0] * k, ballV[1] * k + Math.sin(th) * rr * vb * k, ballV[2] * k + Math.cos(th) * rr * vb * k];
        out.push({ p: e.p.map((x, j) => x + d[j] * (j ? 0.012 : 0.003)), v, t: e.t + rnd() * 6e-5, size: 0.00015 + rnd() * rnd() * 0.0008 });
      }
    } else if (e.kind === 'split') {
      for (let i = 0; i < 24; i++) { const d = sp(2); out.push({ p: e.p.map(x => x), v: [d[0] * 1.5, Math.abs(d[1]) * 2 + 0.3, d[2] * 1.5], t: e.t, size: 0.0003 + rnd() * 0.0006 }); }
    } else if (e.kind === 'hit' && e.count > 20 && rnd() < 0.5) {
      for (let i = 0; i < Math.min(30, e.count / 20); i++) { const d = sp(2); out.push({ p: [e.p[0] + d[0] * 0.15, 0.001, e.p[2] + d[2] * 0.15], v: [d[0], Math.abs(d[1]) * 1.2, d[2]], t: e.t, size: 0.0004 + rnd() * 0.0006 }); }
    }
  }
  return out;
}

// the view: pieces + cracks + dust (+ the intact pane until the pieces exist)
export function createGlassView(ctx, { pane, pieces, lines, capacity = 0, vertices = 0, time, dustCount = 6000, impact, surface: surf = true }) {
  const { THREE, TSL } = ctx;
  const group = new THREE.Group(); group.name = 'glass';
  const h = pane.thickness, F = pane.frame;
  const uTime = time ?? TSL.uniform(0);
  // where the break started, in the pane's own coordinates (the fracture faces' ribs are the front's past places round it)
  const uImpact = TSL.uniform(new THREE.Vector2(...(impact ?? pane.impact ?? [0, 0])));
  // the pane as it stands in the lab: prints where it was handled, smudges, a wipe, dust (each pane its own part of the map)
  const plain = ctx.plainGlass;   // (a preview's comparison: the glass as it was, no film, dust or fracture relief)
  const map = surf && !plain ? glassSurfaceMap(THREE) : null, o = F.origin, surface = map ? { map, strength: ctx.surfaceStrength ?? 1, offset: [((o[0] * 0.37 + o[2] * 0.21) % 1 + 1) % 1, ((o[0] * 0.13 + 0.5) % 1 + 1) % 1] } : null;
  // the intact pane (live, before the shot's pieces are made): the same glass; its box's own axes: x the pane's normal, y its
  // v, z its -u (the frame's U is -z)
  const ENV = glassEnvironment(ctx), SCALE = glassEnvScale(ctx, ENV);
  const { positionGeometry, vec2 } = TSL, sU = -Math.sign(F.U[2] || -1);
  const paneMat = glassPaneMaterial(THREE, { thickness: h, env: ENV, axis: 'x', surface, absorption: plain ? [16.2, 5.0, 4.9] : undefined, edgePath: plain ? h : undefined, uv: vec2(positionGeometry.z.mul(-sU), positionGeometry.y) });
  const intact = new THREE.Mesh(new THREE.BoxGeometry(h, pane.height, pane.width), paneMat);
  intact.position.set(...F.origin); intact.castShadow = false; intact.receiveShadow = false;
  group.add(intact);
  const cap = Math.max(pieces?.length ?? 0, capacity);
  const transforms = pieceTransforms(THREE, Math.max(cap, 1));
  const pieceMat = glassPieceMaterial(THREE, { transforms, thickness: h, time: uTime, env: ENV, surface, origin: uImpact, fracture: plain ? false : undefined, absorption: plain ? [16.2, 5.0, 4.9] : undefined });
  // (the glass reflects the lab it stands in, from STAGE's probes, once they are captured: not the studio photograph, whose
  // bright walls turned the pieces a slant catches into white cards; what it refracts is the frame behind it, as before)
  // (the probe nearest the pane, one read: a pane is small beside the probes' spacing, and the blend along the line reads two)
  if (!ctx.ownStudio) { ctx.probes?.apply(paneMat, { at: F.origin }); ctx.probes?.apply(pieceMat, { at: F.origin }); }
  let geo = pieceGeometry(THREE, pieces ?? [], { thickness: h, capacity: Math.max(vertices, capacity * 60, 6) });
  const mesh = new THREE.Mesh(geo.geometry, pieceMat);
  mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = false;
  group.add(mesh);
  let cracks = null, hair = null;
  const setLines = L => {
    // (tempered glass's thousands of short cracks are each dimmer than annealed glass's long ones)
    const dice = L.length > 2000, c = crackFaces(THREE, L, { frame: F, thickness: h, time: uTime, brightness: dice ? 0.8 : 1.1, env: ENV, scale: SCALE, origin: uImpact, fracture: plain ? false : undefined }), l = crackLines(THREE, L, { frame: F, thickness: h, time: uTime, brightness: dice ? 0.5 : 0.8, env: ENV, scale: SCALE });
    if (!cracks) { cracks = c; hair = l; cracks.name = 'glass-cracks'; hair.name = 'glass-hairlines'; group.add(cracks, hair); return; }
    // (the meshes and their materials stay, compiled; only the geometry is new)
    cracks.geometry.dispose(); hair.geometry.dispose(); cracks.geometry = c.geometry; hair.geometry = l.geometry; c.material.dispose(); l.material.dispose();
  };
  if (lines) setLines(lines);
  else setLines([{ pts: [0, 0, 1e9, 0.001, 0, 1e9], release: 1e9 }]);   // (a placeholder so the material is compiled under the loading bar)
  const dust = glassDust(THREE, { count: dustCount, time: uTime, lit: true });
  dust.mesh.name = 'glass-dust'; mesh.name = 'glass-pieces'; intact.name = 'glass-intact';
  group.add(dust.mesh);
  const q0 = fromBasis(F.U, F.V, F.N);
  // until a piece is placed it sits at rest in the pane
  const rest = (i, pc) => { const p = [0, 1, 2].map(k => F.origin[k] + F.U[k] * pc.c[0] + F.V[k] * pc.c[1]); transforms.set(i, p, q0, 1); };
  (pieces ?? []).forEach((pc, i) => rest(i, pc));
  transforms.update();
  return {
    group, uTime, transforms, mesh, intact, dust, materials: [paneMat, pieceMat], env: ENV, envScale: SCALE, surface, uImpact,
    setLines, rest, setImpact(uv) { uImpact.value.set(uv[0], uv[1]); },
    // the cracks' mirrors (these and any in `more`) onto the lab's probe nearest the pane, once the page has captured it
    // (and the pieces' fracture edges: their reflection of the probe scaled as well, once, after the probe is applied)
    useProbes(more = [], { crackScale = PROBE_CRACK_SCALE, edgeScale = PROBE_EDGE_SCALE } = {}) {
      const e = ctx.ownStudio ? null : probeEnvironment(ctx, F.origin); if (!e) return false;
      for (const o of [cracks, hair, ...more]) o?.setEnvironment?.(e, crackScale);
      if (edgeScale !== 1 && pieceMat.envNode && !pieceMat.userData.edgeLit) {
        const { mix, float, attribute } = TSL;
        pieceMat.envNode = pieceMat.envNode.mul(mix(float(1), float(edgeScale), attribute('edge', 'float')));
        pieceMat.userData.edgeLit = true; pieceMat.needsUpdate = true;
      }
      return true;
    },
    setPieces(list) {   // a live shot's pieces, once made
      geo.geometry.dispose(); geo = pieceGeometry(THREE, list, { thickness: h, capacity: Math.max(vertices, capacity * 60, 6) }); mesh.geometry = geo.geometry;
      list.forEach((pc, i) => rest(i, pc)); transforms.update(); intact.scale.setScalar(1e-6);
    },
    addPiece(i, pc) { return geo.add(i, pc); },
    hideIntact() { intact.scale.setScalar(1e-6); },
    get triangles() { return geo.count / 3; },
  };
}
