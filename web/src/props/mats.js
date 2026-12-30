// The props' materials, made once per page and shared by every prop (one shader and one merged draw each): painted
// steel, painted cast iron, machined and plated steel, hardened jaw plates, a handle's steel, bronze, chrome, rubber, cable,
// canvas, lens glass, the decals' sheet. Every one carries
// Daedala's wear layer (daedala/nodes/wear: chipped edges, grime in corners, settled dust, smudges, broken-up roughness;
// on the paint and the welds also scuffs at hand height and grime at the base), each with its own seed. Colours and roughness are chosen from photographs of shop equipment (none is a measurement); the paint's sheen
// takes Poly Haven's painted-plate roughness (shared/assets.js 'paint', CC0) where it was fetched.
//
//   const M = propMaterials(THREE, { maps, probes, at })   -> { paint(hex), cast(hex, { key, cavity }), machined,
//                                                  jawSteel({ key, faces, cavity }), grip, bronze, hardAnodised,
//                                                  plateTop({ key, centre }),
//                                                  blackOxide, zinc,
//                                                  yellowZinc, stainless, chrome, rubber, hose, cable, anodised,
//                                                  aluminium, knob, weld(hex), canvas(hex), lensGlass, clear,
//                                                  decal(texture), list }
// probes: the page's reflection probes (stage/probes.js; null: none). Every material takes them (its reflections and its
// diffuse light from the lab): blended along the line by x (at: null: the stands, the cannon) or the probe nearest `at`
// (a press or a rig off the line). One set of materials per probe, shared by every prop that reflects it.
import { Fn, float, vec2, vec3, mix, smoothstep, fract, step, abs, min, max, length, color, positionWorld, positionGeometry, normalWorld,
  normalWorldGeometry, uv, texture, mx_noise_float, mx_fractal_noise_float, clamp } from 'three/tsl';
import { wear } from 'daedala/nodes/wear';
import { triplanarSample, surfaceBump } from 'daedala/nodes/surface';

const cache = new WeakMap();   // THREE -> Map(site -> materials)

export function propMaterials(THREE, { maps = {}, probes = null, at = null } = {}) {
  let sites = cache.get(THREE); if (!sites) cache.set(THREE, sites = new Map());
  // the probe these materials reflect: the one nearest `at`, or the line's blend
  let site = probes ? 'line' : 'none';
  if (probes && at) { let best = Infinity; probes.at.forEach((p, i) => { const d = (p[0] - at[0]) ** 2 + (p[1] - at[1]) ** 2 + (p[2] - at[2]) ** 2; if (d < best) { best = d; site = i; } }); }
  if (sites.has(site)) return sites.get(site);
  const list = [], where = typeof site === 'number' ? { at: probes.at[site] } : {};
  const std = (o, name) => { const m = new THREE.MeshStandardNodeMaterial(o); m.name = name; list.push(m); probes?.apply(m, where); return m; };
  const Pm = maps.paint?.ok ? maps.paint : null;
  // the paint's own sheen: the photographed plate's roughness in world space (0.6 m a repeat), about the chosen mean
  const sheen = (m, mean, amount = 0.3) => {
    if (Pm) m.roughnessNode = clamp(float(mean).add(triplanarSample(Pm.orm, { scale: 1 / 0.6 }).g.sub(0.45).mul(amount)), 0.05, 1);
    return m;
  };
  const paints = new Map();
  let seed = 1;
  // where a busy lab wears its kit (chosen): hands and what they carry from 0.8 to 1.6 m, boots, trolleys and the mop up
  // to 0.3 m off the floor
  const busy = { hands: [0.8, 1.6], floor: { y: 0, reach: 0.3 } };
  // painted steel: enamel over a red-oxide primer (dielectric: metalness 0); chipped edges and grime at the base (a
  // little past the node's defaults: well used), scuffs at hand height, grime in the corners, dust
  const paint = (hex, { rough = 0.4, space = 'world' } = {}) => {
    const k = `${hex}|${rough}|${space}`;
    if (!paints.has(k)) paints.set(k, wear(sheen(std({ color: hex, roughness: rough, metalness: 0 }, `paint-${hex.toString(16)}`), rough), { kind: 'paint', seed: seed++, space, relief: 0.00012, edgeRadius: 0.01, ...busy, amount: { edge: 0.65, base: 0.7 } }));
    return paints.get(k);
  };
  // machined steel: ground faces, the grinding's streaks along x in the roughness (about 2 mm apart), burnished edges
  const machined = std({ color: 0x9da2a8, roughness: 0.3, metalness: 1 }, 'machined');
  { const p = positionWorld; machined.roughnessNode = float(0.3).add(mx_noise_float(vec3(p.x.mul(14), p.y.mul(520), p.z.mul(520))).mul(0.07)); }
  wear(machined, { kind: 'metal', seed: seed++, amount: { edge: 0.45, grime: 0.35, dust: 0.25, smudge: 0.4, breakup: 0.35 } });
  const machinedMoving = std({ color: 0x9da2a8, roughness: 0.3, metalness: 1 }, 'machined-moving');
  { const p = positionGeometry; machinedMoving.roughnessNode = float(0.3).add(mx_noise_float(vec3(p.x.mul(14), p.y.mul(520), p.z.mul(520))).mul(0.07)); }
  wear(machinedMoving, { kind: 'metal', seed: seed++, space: 'object', amount: { edge: 0.45, grime: 0.35, dust: 0.25, smudge: 0.4, breakup: 0.35 } });
  const blackOxide = wear(std({ color: 0x1c1c1e, roughness: 0.42, metalness: 0.75 }, 'black-oxide'), { kind: 'metal', seed: seed++, edgeRadius: 0.004 });
  const zinc = wear(std({ color: 0xb9bdc2, roughness: 0.32, metalness: 1 }, 'zinc'), { kind: 'metal', seed: seed++, edgeRadius: 0.004 });
  const yellowZinc = wear(std({ color: 0xcdb57c, roughness: 0.3, metalness: 1 }, 'yellow-zinc'), { kind: 'metal', seed: seed++, edgeRadius: 0.004 });
  const stainless = wear(std({ color: 0xb4b8bd, roughness: 0.22, metalness: 1 }, 'stainless'), { kind: 'metal', seed: seed++, space: 'object', edgeRadius: 0.006 });
  // hard chrome (rams, guide pillars): polished, about 0.06 (chosen); without the probes a rougher 0.2, chosen too, since a
  // polished rod reflecting only the studio photograph's softboxes reads as a lit tube
  const chrome = wear(std({ color: 0xd4d7db, roughness: probes ? 0.06 : 0.2, metalness: 1 }, 'chrome'), { kind: 'chrome', seed: seed++, space: 'object' });
  const rubber = wear(std({ color: 0x0e0e0f, roughness: 0.78, metalness: 0 }, 'rubber'), { kind: 'rubber', seed: seed++ });
  // hydraulic hose: black rubber cover with a printed line along it (dashes of an invented maker's mark)
  const hose = std({ color: 0x111112, roughness: 0.62, metalness: 0 }, 'hose');
  { const q = uv(), dash = step(0.5, fract(q.x.mul(60))).mul(smoothstep(0.022, 0.012, abs(q.y.sub(0.25)))); hose.colorNode = mix(vec3(0.012, 0.012, 0.013), vec3(0.32, 0.31, 0.28), dash); }
  wear(hose, { kind: 'rubber', seed: seed++ });
  const cable = wear(std({ color: 0x2b2e33, roughness: 0.5, metalness: 0 }, 'cable'), { kind: 'rubber', seed: seed++, space: 'object' });
  // clear-anodised aluminium extrusion: satin, its edges burnished; red plastic knobs
  const aluminium = wear(std({ color: 0xc2c6cb, roughness: 0.38, metalness: 1 }, 'aluminium'), { kind: 'metal', seed: seed++, edgeRadius: 0.004, amount: { edge: 0.4, grime: 0.5, dust: 0.25, smudge: 0.35, breakup: 0.35 } });
  const knob = wear(std({ color: 0xb3261e, roughness: 0.42, metalness: 0 }, 'knob'), { kind: 'rubber', seed: seed++, amount: { edge: 0.3, grime: 0.4, dust: 0.2, smudge: 0.2, breakup: 0.25 } });
  // the grinding's streaks along x in a ground face's roughness (about 2 mm apart), about a mean
  const ground = (mean, p = positionWorld) => float(mean).add(mx_noise_float(vec3(p.x.mul(14), p.y.mul(520), p.z.mul(520))).mul(0.07));
  // cast iron under enamel (a vise's body and castings): the sand-cast skin's pits in relief under the paint (noise about
  // 2.5 mm across, 25 micrometres high) and in its sheen; the faces machined after painting (their normal within about 15
  // degrees of up: the ways, the seats) bare ground steel; the paint chipped at the edges to the dark iron under it,
  // scuffed at hand height, grimed where `cavity` says (a float node 0..1 from the caller: its seams). All chosen from
  // photographs of painted machine castings. key: whose cavity (one material per colour and key)
  const casts = new Map();
  const cast = (hex, { key = '', cavity = null } = {}) => {
    const k = `${hex}|${key}`;
    if (!casts.has(k)) {
      const m = std({ color: hex, roughness: 0.5, metalness: 0 }, `cast-${hex.toString(16)}${key ? `-${key}` : ''}`);
      const p = positionWorld, up = smoothstep(0.94, 0.98, normalWorldGeometry.y), skin = mx_fractal_noise_float(p.mul(420), 3, 2, 0.5);
      const sheenR = Pm ? triplanarSample(Pm.orm, { scale: 1 / 0.6 }).g.sub(0.45).mul(0.3) : float(0);
      m.colorNode = mix(color(hex).mul(float(1).add(skin.mul(0.04))), color(0x9da2a8), up);
      m.metalnessNode = up;
      m.roughnessNode = clamp(mix(float(0.48).add(sheenR).add(skin.mul(0.05)), ground(0.3), up), 0.05, 1);
      m.normalNode = surfaceBump(skin.mul(0.000025).mul(float(1).sub(up)));
      wear(m, { kind: 'paint', seed: seed++, relief: 0.0001, edgeRadius: 0.006, ...busy, cavity, primer: [0.045, 0.042, 0.04], amount: { edge: 0.45, grime: 0.6, dust: 0.35, smudge: 0.2, breakup: 0.4, scuff: 0.3, base: 0.5 } });
      casts.set(k, m);
    }
    return casts.get(k);
  };
  // hardened jaw plates: ground steel, the gripping faces (normal along z, within 0.6 mm of a z in `faces`) cut in a
  // diamond serration, two sets of V grooves crossed at right angles on the diagonals, 2 mm apart and 0.3 mm deep, grime in
  // the grooves (chosen from photographs of serrated vise jaws). Drawn in relief only: the faces stay where they are
  const jawSteels = new Map();
  const jawSteel = ({ key = '', faces = [], cavity = null } = {}) => {
    if (!jawSteels.has(key)) {
      const m = std({ color: 0x8f949a, roughness: 0.3, metalness: 1 }, `jaw-steel${key ? `-${key}` : ''}`);
      const p = positionWorld, P = 0.002, v = t => abs(fract(t).sub(0.5)).mul(2);
      const on = faces.reduce((a, z) => max(a, smoothstep(0.0006, 0.0002, abs(p.z.sub(z)))), float(0)).mul(smoothstep(0.9, 0.97, abs(normalWorldGeometry.z)));
      const crest = min(v(p.x.add(p.y).div(P)), v(p.x.sub(p.y).div(P)));
      m.roughnessNode = ground(0.3);
      m.normalNode = surfaceBump(crest.mul(0.0003).mul(on));
      const grooves = float(1).sub(crest).mul(on).mul(0.7);
      wear(m, { kind: 'metal', seed: seed++, edgeRadius: 0.003, cavity: cavity ? max(cavity, grooves) : grooves, amount: { edge: 0.45, grime: 0.5, dust: 0.25, smudge: 0.35, breakup: 0.35 } });
      jawSteels.set(key, m);
    }
    return jawSteels.get(key);
  };
  // a handle's steel: ground bright, rubbed by hands (smoother and darker in blotches, fingerprints, scratches) where it is
  // held (chosen)
  const grip = std({ color: 0xa4a9af, roughness: 0.28, metalness: 1 }, 'grip');
  grip.roughnessNode = ground(0.28);
  wear(grip, { kind: 'metal', seed: seed++, edgeRadius: 0.003, hands: busy.hands, amount: { edge: 0.5, grime: 0.3, dust: 0.15, smudge: 0.7, breakup: 0.35, scuff: 0.8 } });
  // hard-anodised aluminium (the stands' clamp blocks, jaws and shelves): dark grey and satin, the end mill's passes in its
  // roughness (fine streaks about 1 mm apart across the faces), worn through to bare aluminium in chips on its edges and
  // where hands work it (the hands' band: knobs turned, blocks slid along the slot), not everywhere (chosen from
  // photographs of hard-anodised fixture parts)
  const hardAnodised = std({ color: 0x52575e, roughness: 0.5, metalness: 0.35 }, 'hard-anodised');
  { const p = positionWorld; hardAnodised.roughnessNode = float(0.5).add(mx_noise_float(vec3(p.x.mul(900), p.y.mul(30), p.z.mul(900))).mul(0.06)); }
  wear(hardAnodised, { kind: 'anodised', seed: seed++, edgeRadius: 0.004, hands: busy.hands, amount: { edge: 0.3, grime: 0.45, dust: 0.3, smudge: 0.3, breakup: 0.35, scuff: 0.45 } });
  // a table's top plate (centre [x, z]: the table's middle): dark steel, its top face surface-ground, the wheel's passes
  // two families of crossed arcs (a cup wheel about 0.5 m across, its passes about 5 mm apart, centred either side of the
  // plate: the scale that reads at a metre) in the sheen and a touch in the colour, finer scratches within them; the
  // edges and underside painted black; oil smudges, dust, chipped edges (all chosen from photographs of ground plates; the
  // top stays dark, so what stands on it reads against it)
  const plates = new Map();
  const plateTop = ({ key = '', centre = [0, 0] } = {}) => {
    if (!plates.has(key)) {
      const m = std({ color: 0x15171a, roughness: 0.55, metalness: 0 }, `plate-top${key ? `-${key}` : ''}`);
      const p = positionWorld, up = smoothstep(0.94, 0.98, normalWorldGeometry.y), q = vec2(p.x.sub(centre[0]), p.z.sub(centre[1]));
      const arc = (c, f) => abs(fract(length(q.sub(vec2(c[0], c[1]))).mul(f)).sub(0.5)).mul(2);
      const lines = max(arc([-0.25, -0.22], 200), arc([0.25, 0.22], 200)), fine = arc([-0.25, -0.22], 900).mul(arc([0.25, 0.22], 900));
      const wob = mx_noise_float(vec3(p.x.mul(40), 0, p.z.mul(40))).mul(0.05);
      m.colorNode = mix(color(0x15171a), color(0x30343a).mul(float(0.92).add(lines.mul(0.14))), up);
      m.metalnessNode = up.mul(0.85);
      m.roughnessNode = mix(float(0.55), float(0.26).add(lines.mul(0.11)).add(fine.mul(0.05)).add(wob), up);
      wear(m, { kind: 'paint', seed: seed++, edgeRadius: 0.004, primer: [0.045, 0.042, 0.04], amount: { edge: 0.45, grime: 0.45, dust: 0.5, smudge: 0.6, breakup: 0.4 } });
      plates.set(key, m);
    }
    return plates.get(key);
  };
  // cast bronze (a screw's bush): a warm metal, turned, darkened at its edges and in its corners (chosen)
  const bronze = wear(std({ color: 0xa8814a, roughness: 0.34, metalness: 1 }, 'bronze'), { kind: 'metal', seed: seed++, edgeRadius: 0.003, amount: { edge: 0.4, grime: 0.6, dust: 0.25, smudge: 0.3, breakup: 0.4 } });
  const anodised = wear(std({ color: 0x1b1d21, roughness: 0.42, metalness: 0.7 }, 'anodised'), { kind: 'anodised', seed: seed++, edgeRadius: 0.005 });
  // weld beads: the paint over a bead's ripples (a ripple every 2.5 mm along it: uv.x runs along a tube 0..1, so the
  // bead's length sets the count; chosen)
  const welds = new Map();
  const weld = hex => {
    if (!welds.has(hex)) { const m = std({ color: hex, roughness: 0.5, metalness: 0 }, `weld-${hex.toString(16)}`); wear(m, { kind: 'paint', seed: seed++, floor: busy.floor, amount: { edge: 0.2, grime: 0.7, dust: 0.4, smudge: 0, breakup: 0.5 } }); welds.set(hex, m); }
    return welds.get(hex);
  };
  // canvas (sandbags): a matt woven cover, scuffed lighter, dusty from the floor
  const canvases = new Map();
  const canvas = hex => {
    if (!canvases.has(hex)) canvases.set(hex, wear(std({ color: hex, roughness: 0.92, metalness: 0 }, `canvas-${hex.toString(16)}`), { kind: 'rubber', seed: seed++, floor: busy.floor, amount: { edge: 0.4, grime: 0.4, dust: 0.5, smudge: 0, breakup: 0.3 } }));
    return canvases.get(hex);
  };
  // a lens's front element: coated glass, seen as a dark blue mirror (metalness 1 for its reflection, chosen)
  const lensGlass = std({ color: 0x1d2b46, roughness: 0.04, metalness: 1 }, 'lens-glass');
  // clear plastic (a reservoir's moulded tank, the water in it): see-through, glossy, drawn after the opaque parts and not
  // in the shadow map (opacity 0.22 and roughness 0.06, chosen from photographs; no wear layer: it would chip a clear part)
  const clear = std({ color: 0xe8eef2, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.22, depthWrite: false }, 'clear');
  clear.userData.noCast = true;
  // the decals' sheet: an invented sticker set drawn to one texture (props/decals.js); cut out by its alpha, semi-gloss
  // vinyl, dusty and smudged like the rest
  const decals = new Map();
  const decal = tex => {
    if (!decals.has(tex)) {
      const m = std({ roughness: 0.38, metalness: 0, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }, 'decal');
      m.userData.noCast = true;   // (lying on the face it marks: its shadow is that face's own; Batch keeps it out of the map)
      const t = texture(tex);
      m.colorNode = t.rgb; m.opacityNode = t.a;
      wear(m, { kind: 'rubber', seed: seed++, amount: { edge: 0, grime: 0.2, dust: 0.3, smudge: 0.2, breakup: 0.3 } });
      decals.set(tex, m);
    }
    return decals.get(tex);
  };
  void Fn; void vec2; void normalWorld;
  const M = { paint, cast, jawSteel, grip, bronze, hardAnodised, plateTop, machined, machinedMoving, aluminium, knob, blackOxide, zinc, yellowZinc, stainless, chrome, rubber, hose, cable, anodised, weld, canvas, lensGlass, clear, decal, list };
  sites.set(site, M);
  return M;
}
