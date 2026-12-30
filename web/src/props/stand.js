// The targets' stands: T-slot aluminium extrusion (a 40 mm profile with a slot down each face, the T-shaped channel
// behind its lips and the centre bore: what shows at a cut end), cast corner brackets with their screws, T-slot clamp
// blocks, the clamps' jaws with rubber pads and star knobs, levelling feet, a painted top for the tables, and a cast-iron
// machine vise (the wood-end's). One per line station, by its stand's kind ('frame', 'beam', 'post', 'table', 'vise';
// 'floor' has none).
//
// Places and sizes are set.js's stands, part for part, so a target clamped there is clamped here: the rail's
// top (lab.studio.rail.height) under the feet, the uprights at stand.uprights, the clamps at stand.clamps, the jaws either
// side of the target's thickness.
//
//   const s = create(THREE, { station, rail, maps, probes })  -> { group, mounts, dispose(), stats }
// mounts: { top: the stand's top middle, clamps: [each clamp's middle] }
import { abs, max, smoothstep, positionWorld } from 'three/tsl';
import { use, Batch, rbox, extrude, outline, circle, lathe, hexPrism, at, sidesFor } from './geo.js';
import { propMaterials } from './mats.js';
import { propDecals } from './decals.js';
import { capScrew } from './hardware.js';
import { TARGETS } from '../solids/targets.js';

const cache = new Map();
// a 40 mm T-slot profile's outline (counter-clockwise, metres, centred), scaled to `size`: each face has a slot 8.2 mm
// wide, lips 4.3 mm thick, the channel behind them 16.5 mm wide narrowing to 6 mm at 11.5 mm deep (chosen from the common
// 40-series profiles' drawings, rounded); the corners rounded 1.5 mm, the lips 0.4 mm, each fillet one face (smooth
// normals round it: at a millimetre or two a pixel it reads as the arc did)
function tslotOutline(size) {
  const k = size / 0.04, h = 0.02 * k, so = 0.0041 * k, lip = 0.0043 * k, cw = 0.00825 * k, cd = 0.0115 * k, cb = 0.003 * k;
  // one face (the bottom, y = -h) from its left corner to its right, the slot in its middle; rotated for the others
  const face = [[-h, -h], [-so, -h], [-so, -h + lip], [-cw, -h + lip], [-cb, -h + cd], [cb, -h + cd], [cw, -h + lip], [so, -h + lip], [so, -h]];
  const radii = [0.0015 * k, 0.0004 * k, 0.0004 * k, 0.0008 * k, 0.0006 * k, 0.0006 * k, 0.0008 * k, 0.0004 * k, 0.0004 * k];
  const pts = [], R = [];
  for (let f = 0; f < 4; f++) {
    const a = f * Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
    face.forEach(([x, y], i) => { pts.push([x * c - y * s, x * s + y * c]); R.push(radii[i]); });
  }
  return { O: outline(pts, R, { seg: 1 }), bore: circle(0.0034 * k, 10) };
}
// an extrusion of length L along an axis, centred at p (its profile cached per size; the tear stations' posts take it too)
export function extrusion(B, M, size, L, p, axis = 'y') {
  const key = size; if (!cache.has(key)) cache.set(key, tslotOutline(size));
  const { O, bore } = cache.get(key);
  // (the ends' edges rounded 0.3 mm, chosen: under the lips' 0.4 mm fillets, the outline's least convex radius; an end
  // rounding past a fillet's radius turns that fillet's arc inside out and folds the end cap over itself)
  const g = extrude(O, L, { bevel: 0.0003 * size / 0.04, seg: 1, holes: [bore] });
  g.translate(0, 0, -L / 2);
  const r = axis === 'y' ? [-Math.PI / 2, 0, 0] : axis === 'x' ? [0, Math.PI / 2, 0] : [0, 0, 0];
  B.add(g, M.aluminium, at(p[0], p[1], p[2], ...r));
}
// a corner bracket: two plates from the corner p, one along a lying on the face that looks along b, one along b on the
// face that looks along a, each with a button-head screw into the slot
function bracket(B, M, p, a, b, size = 0.04) {
  const L = size * 0.9, t = 0.004, w = size * 0.8;
  // (built directly: the leg along a lies on the face whose normal is b, and the other way round)
  for (const [d, n] of [[a, b], [b, a]]) {
    const sx = Math.abs(d[0]) ? L : Math.abs(n[0]) ? t : w, sy = Math.abs(d[1]) ? L : Math.abs(n[1]) ? t : w, sz = Math.abs(d[2]) ? L : Math.abs(n[2]) ? t : w;
    B.add(rbox(sx, sy, sz, { r: 0.0012, seg: 1 }), M.aluminium, at(p[0] + d[0] * L / 2 + n[0] * t / 2, p[1] + d[1] * L / 2 + n[1] * t / 2, p[2] + d[2] * L / 2 + n[2] * t / 2));
    capScrew(B, M, [p[0] + d[0] * L * 0.62 + n[0] * t, p[1] + d[1] * L * 0.62 + n[1] * t, p[2] + d[2] * L * 0.62 + n[2] * t], n, { d: 0.006, button: true });
  }
}
// a star knob (five lobes, red plastic) on its stud, along +x from p
function starKnob(B, M, p, dir = [1, 0, 0], d = 0.034) {
  const R = d / 2, pts = [];
  for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5, r = i % 2 ? R * 0.62 : R; pts.push([r * Math.cos(a), r * Math.sin(a)]); }
  const g = extrude(outline(pts, pts.map((_, i) => (i % 2 ? R * 0.35 : R * 0.3)), { seg: 2 }), d * 0.36, { bevel: d * 0.05, seg: 1 });
  const yaw = dir[0] >= 0 ? Math.PI / 2 : -Math.PI / 2;
  B.add(g, M.knob, at(p[0], p[1], p[2], 0, yaw, 0));
  B.add(lathe([[0, 0], [d * 0.22, 0, d * 0.02], [d * 0.18, d * 0.3, d * 0.02], [0, d * 0.3]], { sides: sidesFor(d * 0.22), seg: 1, axis: 'x' }), M.knob, at(p[0] + Math.sign(dir[0]) * d * 0.36, p[1], p[2], 0, dir[0] >= 0 ? 0 : Math.PI, 0));
}

export function create(THREE, { station, rail, maps = {}, probes = null } = {}) {
  use(THREE);
  const M = propMaterials(THREE, { maps, probes });
  const group = new THREE.Group(); group.name = `props:stand:${station.id}`;
  const B = new Batch();
  const c = station.centre, s = station.stand, T = station.target, RH = rail.height, tube = 0.04;
  const mounts = { top: [c[0], s.top, c[2] ?? 0], clamps: (s.clamps ?? []).map(k => k.centre) };
  const foot = (x, z) => {   // a levelling foot under a crossbar's end: a pad, a hex, the stud
    B.add(lathe([[0, 0], [0.016, 0, 0.002], [0.016, 0.006, 0.002], [0.006, 0.008], [0, 0.008]], { sides: sidesFor(0.016), seg: 1 }), M.rubber, at(x, RH, z));
    B.add(hexPrism(0.013, 0.006), M.zinc, at(x, RH + 0.008, z));
  };
  const base = (x, z) => {
    extrusion(B, M, tube, 0.3, [x, RH + 0.034, z], 'x'); extrusion(B, M, tube, 0.3, [x, RH + 0.034, z], 'z');
    for (const [dx, dz] of [[-0.13, 0], [0.13, 0], [0, -0.13], [0, 0.13]]) foot(x + dx, z + dz);
  };
  const upright = (x, z, y0, top) => extrusion(B, M, tube, top - y0, [x, (top + y0) / 2, z], 'y');

  if (s.kind === 'frame' || s.kind === 'beam') {
    const z0 = s.uprights[0][2], z1 = s.uprights[1][2], yb = RH + 0.034;
    extrusion(B, M, tube, z1 - z0 + 0.36, [c[0], yb, (z0 + z1) / 2], 'z');
    for (const zz of [z0, z1]) {
      extrusion(B, M, tube, 0.36, [c[0], yb, zz], 'x');
      for (const dx of [-0.16, 0.16]) foot(c[0] + dx, zz);
      // the upright's foot brackets, front and back
      for (const sx of [-1, 1]) bracket(B, M, [c[0] + sx * tube / 2, yb + tube / 2, zz], [sx, 0, 0], [0, 1, 0]);
    }
    for (const zz of [z0, z1]) upright(c[0], zz, yb + tube / 2, s.top);
    extrusion(B, M, tube, z1 - z0 - tube, [c[0], s.top - tube / 2, (z0 + z1) / 2], 'z');
    for (const zz of [z0, z1]) { const dz = zz < (z0 + z1) / 2 ? 1 : -1; bracket(B, M, [c[0], s.top - tube, zz + dz * tube / 2], [0, -1, 0], [0, 0, dz]); }
    for (const k of s.clamps) {
      const zEdge = k.centre[2] < (z0 + z1) / 2 ? z0 : z1, inward = -Math.sign(zEdge - (z0 + z1) / 2) || 1;
      // the clamp block on the upright's inner face (T-slot): as thick as the room to the target's edge allows, 26 mm at
      // most and a millimetre short of the edge. lab.json's clamps run past the target's edge into it, so the jaws hang
      // from the block and nothing reaches into the target
      const face = zEdge + inward * tube / 2, edge = c[2] + (inward > 0 ? T.min[2] : T.max[2]);
      const bt = Math.min(0.026, (edge - face) * inward - 0.001), bz = face + inward * bt / 2;
      B.add(rbox(0.05, 0.05, bt, { r: Math.min(0.002, bt / 4), seg: 2 }), M.hardAnodised, at(c[0], k.centre[1], bz));
      for (const sy of [-1, 1]) capScrew(B, M, [c[0] + 0.025, k.centre[1] + sy * 0.014, bz], [1, 0, 0], { d: 0.005 });
      jaws(B, M, station, k);
    }
  } else if (s.kind === 'post') {
    // (the post stops under the clamp's shelf: lab.json's stand top is inside the clamp, where the target's edge is)
    const shelf = Math.min(...s.clamps.map(k => k.centre[1] - k.size[1] / 2 - 0.012));
    base(c[0], 0); upright(c[0], 0, RH + 0.054, Math.min(s.top - 0.012, shelf));
    for (const k of s.clamps) {
      B.add(rbox(k.size[0] + 0.03, 0.012, k.size[2], { r: 0.0015, seg: 2 }), M.hardAnodised, at(c[0], k.centre[1] - k.size[1] / 2 - 0.006, k.centre[2]));
      jaws(B, M, station, k, 0.01, 0.006);
    }
  } else if (s.kind === 'table') {
    const top = s.top, [tw, td] = s.size;
    B.add(rbox(tw, 0.012, td, { r: 0.002, seg: 2 }), M.plateTop({ key: station.id, centre: [c[0], 0] }), at(c[0], top - 0.006, 0));
    for (const [dx, dz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) { extrusion(B, M, 0.03, top - 0.012 - RH - 0.008, [c[0] + dx * (tw / 2 - 0.03), (top - 0.012 + RH + 0.008) / 2, dz * (td / 2 - 0.03)], 'y'); foot(c[0] + dx * (tw / 2 - 0.03), dz * (td / 2 - 0.03)); }
    for (const dz of [-1, 1]) extrusion(B, M, 0.03, tw - 0.09, [c[0], RH + 0.06, dz * (td / 2 - 0.03)], 'x');
    for (const dx of [-1, 1]) extrusion(B, M, 0.03, td - 0.09, [c[0] + dx * (tw / 2 - 0.03), top - 0.03, 0], 'z');
  } else if (s.kind === 'vise') {
    // a machine vise on the board's far end, its jaws closed on the board. lab.json's clamp is the two jaw plates and the
    // board between them over the clamp's length (x) and height: the fixed jaw's plate on the board's back face, the
    // moving jaw's on its front. Under the plates only, the cast body (its top at the plates' feet, clear of the board's
    // underside; nothing under the board's free length); in front, the end plate held to the body by two cap screws, the
    // screw from the moving jaw through the end plate's bronze bush to the handle's boss, its thread showing between them,
    // and the handle's bar through the boss, a knob on each end. The body and end plate cast iron painted a dark slate
    // over a sand-cast skin, their machined faces bare; the plates hardened and ground, their gripping faces serrated; a
    // maker's plate on the body's side (invented: props/decals.js). Finishes chosen from photographs of machine vises.
    // What flies past it in the bakes (the stand check, tools/solids/hold-check.mjs: the wood-end's pieces and chips,
    // and the pine's and the plate's that come down the line) crosses the space round the plates and the body, so every
    // part keeps the outline it had (the plates, the body, the end plate, the collars, the bar and knobs, the screw inside
    // its old rod) and the detail is in the finishes and inside those outlines; the few parts added stand where nothing in
    // the bakes goes.
    const k = s.clamps[0], kx = k.centre[0], ky = k.centre[1], kw = k.size[0], kh = k.size[1];
    const fz0 = c[2] + T.min[2], fz1 = c[2] + T.max[2];                        // the board's back and front faces
    const kz0 = k.centre[2] - k.size[2] / 2, kz1 = k.centre[2] + k.size[2] / 2;  // the plates' outer faces
    const jy0 = ky - kh / 2, by0 = jy0 - 0.035, bz0 = kz0 - 0.012, bz1 = kz1 + 0.06, hz = kz1 + 0.095, ep = bz1 - 0.015;
    // grime where the parts meet: the plates' feet on the body, the end plate's back on the body, the thrust collar
    // (chosen widths)
    const P = positionWorld, seam = (v, v0, w) => smoothstep(w, 0, abs(v.sub(v0)));
    const cavity = max(seam(P.y, jy0, 0.004), max(seam(P.z, ep, 0.003), seam(P.z, kz1, 0.002))).mul(0.8);
    const iron = M.cast(0x36424d, { key: 'vise', cavity }), plate = M.jawSteel({ key: 'vise', faces: [fz0, fz1], cavity });
    base(kx, 0); upright(kx, 0, RH + 0.054, by0);
    // the body and the end plate (as they were), the end plate's two cap screws
    B.add(rbox(kw, jy0 - by0, bz1 - bz0, { r: 0.003, seg: 2 }), iron, at(kx, (by0 + jy0) / 2, (bz0 + bz1) / 2));
    B.add(rbox(kw, ky + 0.02 - jy0, 0.015, { r: 0.002, seg: 2 }), iron, at(kx, (jy0 + ky + 0.02) / 2, bz1 - 0.0075));
    for (const sx of [-1, 1]) capScrew(B, M, [kx + sx * 0.027, jy0 + 0.01, bz1], [0, 0, 1], { d: 0.006 });
    // the jaw plates (as they were: they hold the board)
    B.add(rbox(kw, kh, fz0 - kz0, { r: 0.0015, seg: 2 }), plate, at(kx, ky, (kz0 + fz0) / 2));
    B.add(rbox(kw, kh, kz1 - fz1, { r: 0.0015, seg: 2 }), plate, at(kx, ky, (fz1 + kz1) / 2));
    // the screw: inside the old rod (its 14-sided turning's inscribed radius, 6.8 mm) from the moving jaw to inside the
    // handle's boss, closed at both ends; a trapezoidal thread (4 mm pitch, chosen) from the thrust collar to the end
    // plate, plain through the bush
    const rT = 0.007 * Math.cos(Math.PI / 14) * (1 - 2e-6), rR = 0.0056, pitch = 0.004, prof = [[0, 0], [rR, 0]];
    for (let z = 0.006; z + pitch <= ep - kz1 + 1e-9; z += pitch) prof.push([rR, z + pitch * 0.3], [rT, z + pitch * 0.5], [rT, z + pitch * 0.8], [rR, z + pitch]);
    prof.push([rR, hz + 0.009 - kz1], [0, hz + 0.009 - kz1]);
    B.add(lathe(prof, { sides: 14, axis: 'z' }), M.machined, at(kx, ky, kz1));
    // the thrust collar, the bronze bush and the handle's boss (as they were: their outlines, finer turned inside them)
    const collar = (r, h, z, m) => { const n = sidesFor(r), kr = Math.cos(Math.PI / n) * (1 - 2e-6); B.add(lathe([[0, 0], [r * kr, 0, 0.001], [r * kr, h, 0.001], [0, h]], { sides: 32, seg: 1, axis: 'z' }), m, at(kx, ky, z)); };
    collar(0.011, 0.006, kz1, M.machined); collar(0.013, 0.006, bz1, M.bronze); collar(0.012, 0.02, hz - 0.01, M.machined);
    // the handle's bar and its knobs: their profiles as they were, turned finer (24 and 32 sides, smooth round) and drawn
    // inside the coarser surfaces they had (12 and 10 sides: each radius times the old polygon's cos(pi / n), its apothem,
    // so every new point lies on or inside the old faces: a splinter rests on the bar in the bake), the bar's ends closed
    // under the knobs
    const kBar = Math.cos(Math.PI / 12) * (1 - 2e-6), kKnob = Math.cos(Math.PI / sidesFor(0.011)) * (1 - 2e-6);
    B.add(lathe([[0, -0.06], [0.006 * kBar, -0.06], [0.006 * kBar, 0.06], [0, 0.06]], { sides: 24, axis: 'x' }), M.grip, at(kx, ky, hz));
    for (const sx of [-1, 1]) B.add(lathe([[0, 0], [0.011 * kKnob, 0, 0.003], [0.011 * kKnob, 0.014, 0.003], [0, 0.014]], { sides: 32, seg: 1, axis: 'x' }), M.knob, at(kx + sx * 0.06 - (sx < 0 ? 0.014 : 0), ky, hz));
    // the maker's plate on the body's side (+x): aluminium, 0.8 mm, its sticker reading along -z
    const D = propDecals(THREE), py = (by0 + jy0) / 2, pz = (bz0 + bz1) / 2;
    B.add(rbox(0.0008, 0.018, 0.07, { r: 0.0003, seg: 1 }), M.aluminium, at(kx + kw / 2 + 0.0004, py, pz));
    B.add(D.quad('plate-vise', 0.068, 0.017), M.decal(D.texture), at(kx + kw / 2 + 0.0009, py, pz, 0, Math.PI / 2, 0));
    // two cast ribs and a foot lip on the body's +x side (where the hold check finds nothing crossing: a rib on its front
    // and a casting behind the fixed plate were crossed, and are left out)
    for (const dz of [-0.05, 0.05]) B.add(rbox(0.004, jy0 - by0 - 0.004, 0.008, { r: 0.0015, seg: 2 }), iron, at(kx + kw / 2 + 0.002, (by0 + jy0) / 2 - 0.002, pz + dz));
    B.add(rbox(0.004, 0.006, bz1 - bz0, { r: 0.0015, seg: 2 }), iron, at(kx + kw / 2 + 0.002, by0 + 0.003, pz));
  }
  const meshes = B.build(group, { name: `stand:${station.id}` });
  return { group, mounts, stats: { draws: meshes.length, tris: Math.round(B.tris) }, dispose() { group.traverse(o => o.geometry?.dispose()); group.removeFromParent(); } };
}

// the clamp's two jaws either side of the target (x), a rubber pad on each face, a star knob on the far jaw. Each pad
// closes on the target where it reaches furthest under the pad: its shape as the solids bake has it
// (web/src/solids/targets.js) where there is one (the plate's rim leans across its clamp), lab.json's target box otherwise
function jaws(B, M, station, k, jt = 0.012, gap = 0.007) {
  const [x0, x1] = heldFaces(station, k, [k.size[1] * 0.41 - 0.0006, k.size[2] * 0.41 - 0.0006]);   // (the pads' flat faces)
  for (const sx of [-1, 1]) {
    const f = sx < 0 ? x0 : x1;
    B.add(rbox(jt, k.size[1], k.size[2], { r: 0.002, seg: 2 }), M.hardAnodised, at(f + sx * gap, k.centre[1], k.centre[2]));
    B.add(rbox(0.0015, k.size[1] * 0.82, k.size[2] * 0.82, { r: 0.0006, seg: 1 }), M.rubber, at(f + sx * 0.00075, k.centre[1], k.centre[2]));
  }
  starKnob(B, M, [x1 + gap + jt / 2, k.centre[1], k.centre[2]], [1, 0, 0], 0.032);
}
// the target's faces (world x) under a clamp's pads (`pad`: their faces' half height and depth): the shape
// sampled over the pads' footprint, a 9 x 9 grid, each column scanned along x in 0.05 mm steps, the outermost found to a
// micrometre between its step and the one before
function heldFaces(station, k, pad) {
  const c = station.centre, T = station.target, shape = TARGETS[station.id]?.(), h = 0.00005;
  if (!shape) return [c[0] + T.min[0], c[0] + T.max[0]];
  let lo = [Infinity], hi = [-Infinity];
  const xa = T.min[0] - 0.002, n = Math.ceil((T.max[0] - T.min[0] + 0.004) / h);
  for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
    const y = k.centre[1] - c[1] + (i / 4 - 1) * pad[0], z = k.centre[2] - c[2] + (j / 4 - 1) * pad[1];
    for (let q = 0; q <= n; q++) { const x = xa + q * h; if (shape.sdf(x, y, z) < 0) { if (x < lo[0]) lo = [x, y, z]; if (x > hi[0]) hi = [x, y, z]; } }
  }
  if (!(lo[0] <= hi[0])) return [c[0] + T.min[0], c[0] + T.max[0]];
  const edge = ([x, y, z], d) => { let a = x, b = x + d * h; for (let i = 0; i < 6; i++) { const m = (a + b) / 2; if (shape.sdf(m, y, z) < 0) a = m; else b = m; } return b; };
  return [c[0] + edge(lo, -1), c[0] + edge(hi, 1)];
}
