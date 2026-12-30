// The wrecking ball's gantry: a portal of two wide-flange columns on anchored base plates with gussets, a back stay to
// each (a square tube from the column's web down to its own anchored foot, behind the swing), knee braces in the portal,
// an I-section beam across the column caps with end plates and bolts, and under its middle the pivot: a clevis bolted to
// the beam's bottom flange, its pin, nut and split pin, and the wire rope's thimble round the pin (the line itself, from
// the pivot to the ball, is BONDS's: web/src/bonds/wall.js). Safety yellow, worn; invented plates and a swing warning.
//
// Places and sizes are set.js's gantry: the columns' middles set.size[0] / 2 + 0.55 either side of the wall's middle in
// the pivot's plane (z = set.pivot[2]), the beam's underside 0.09 m over the pivot, the pin's axis through the pivot.
// (Nothing here is in the wall's bake: the ball's line is a rigid pendulum about the pivot.)
//
//   const g = create(THREE, { station, maps, probes })  -> { group, mounts: { pivot, columns, plate }, dispose(), stats }
import { use, Batch, rbox, extrude, outline, rect, lathe, iBeam, hexPrism, at } from './geo.js';
import { propMaterials } from './mats.js';
import { propDecals } from './decals.js';
import { bolt, anchor, capScrew, weldLine, gusset } from './hardware.js';

const YELLOW = 0xc9a227;   // safety yellow (set.js's gantry colour, kept)

export function create(THREE, { station, maps = {}, probes = null } = {}) {
  use(THREE);
  const c = station.centre, S = station.set, pv = S.pivot;
  const M = propMaterials(THREE, { maps, probes, at: [c[0], 2, pv[2]] }), D = propDecals(THREE);
  const group = new THREE.Group(); group.name = `props:wreck:${station.id}`;
  const B = new Batch(), paint = M.paint(YELLOW, { rough: 0.5 }), weld = M.weld(YELLOW);
  const X = pv[0], Z = pv[2], half = S.size[0] / 2 + 0.55;
  const bpT = 0.03, colH0 = bpT, beamY = pv[1] + 0.09, capT = 0.02, colTop = beamY - capT, colH = colTop - colH0;
  const cd = 0.2, cb = 0.2, ctw = 0.009, ctf = 0.015;   // the columns' section (a 200 mm wide-flange, chosen)

  for (const side of [-1, 1]) {
    const cx = X + side * half;
    // ---- the column: depth along x (its flanges face the portal's inside and out), the web to the front
    B.add(iBeam(cd, cb, ctw, ctf, 0.018, colH, { axis: 'y', bevel: 0.0025 }), paint, at(cx, colH0 + colH / 2, Z, 0, Math.PI / 2, 0));
    // its base plate, four anchors, a gusset each side on the flanges and two on the web, the welds round its foot
    B.add(rbox(0.5, bpT, 0.5, { r: 0.005, seg: 2 }), paint, at(cx, bpT / 2, Z));
    for (const ax of [-1, 1]) for (const az of [-1, 1]) anchor(B, M, [cx + ax * 0.19, bpT, Z + az * 0.19], { d: 0.024 });
    for (const ax of [-1, 1]) {
      gusset(B, paint, [cx + ax * cd / 2, bpT, Z], [ax, 0, 0], 0.15, 0.28, 0.014);
      gusset(B, paint, [cx, bpT, Z + ax * ctw / 2], [0, 0, ax], 0.08, 0.2, 0.012);
      weldLine(B, weld, [[cx + ax * (cd / 2 + 0.002), bpT + 0.004, Z - cb / 2], [cx + ax * (cd / 2 + 0.002), bpT + 0.004, Z + cb / 2]], 0.005);
    }
    // the cap plate the beam is bolted down to
    B.add(rbox(0.3, capT, 0.26, { r: 0.004, seg: 2 }), paint, at(cx, colTop + capT / 2, Z));
    // a knee brace into the portal: a square tube from the column's inner flange to the beam's underside, its end plates
    {
      const a = [cx - side * cd / 2, colTop - 0.62, Z], b = [cx - side * 0.72, beamY, Z];
      const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy), th = Math.atan2(-dx, dy);
      B.add(rbox(0.08, L - 0.03, 0.08, { r: 0.004, seg: 2 }), paint, at((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Z, 0, 0, th));
      B.add(rbox(0.012, 0.16, 0.12, { r: 0.002, seg: 2 }), paint, at(a[0] - side * 0.006, a[1] + 0.01, Z));
      B.add(rbox(0.16, 0.012, 0.12, { r: 0.002, seg: 2 }), paint, at(b[0] - side * 0.01, beamY - 0.006, Z));
      gusset(B, paint, [cx - side * cd / 2, beamY, Z], [-side, 0, 0], 0.22, 0.22, 0.014, true);
    }
    // the back stay: a square tube from a fin on the column's web down and back to its own anchored foot, behind the
    // swing (the front stays clear for the rubble)
    {
      const top = [cx, 2.7, Z - ctw / 2 - 0.06], foot = [cx, bpT + 0.04, Z - 1.3];
      const dy = top[1] - foot[1], dz = top[2] - foot[2], L = Math.hypot(dy, dz), ph = Math.atan2(dz, dy);
      B.add(rbox(0.1, L - 0.06, 0.1, { r: 0.005, seg: 2 }), paint, at(cx, (top[1] + foot[1]) / 2, (top[2] + foot[2]) / 2, ph, 0, 0));
      B.add(rbox(0.014, 0.22, 0.14, { r: 0.002, seg: 2 }), paint, at(cx + 0.057, top[1], Z - ctw / 2 - 0.07));
      for (const k of [-1, 1]) bolt(B, M, [cx + 0.064, top[1] + k * 0.06, Z - ctw / 2 - 0.1], [1, 0, 0], { d: 0.018, len: 0.01 });
      B.add(rbox(0.32, 0.025, 0.32, { r: 0.004, seg: 2 }), paint, at(cx, 0.0125, foot[2]));
      B.add(rbox(0.014, 0.16, 0.2, { r: 0.002, seg: 2 }), paint, at(cx + 0.057, 0.025 + 0.08, foot[2] + 0.02));
      for (const az of [-1, 1]) anchor(B, M, [cx - 0.1, 0.025, foot[2] + az * 0.1], { d: 0.02 });
    }
    // the warning at eye height on an aluminium sign riveted across the flanges' front edges, and the station's sticker
    // on the web below it (within the web's flat between the root fillets: 134 mm)
    const sz = Z + cb / 2 + 0.001;
    B.add(rbox(cd, 0.1, 0.002, { r: 0.003, seg: 2 }), M.aluminium, at(cx, 1.6, sz));
    B.add(D.quad('warn-swing', cd - 0.01, 0.095), M.decal(D.texture), at(cx, 1.6, sz + 0.0012));
    for (const rx of [-1, 1]) for (const ry of [-1, 1]) capScrew(B, M, [cx + rx * (cd / 2 - 0.007), 1.6 + ry * 0.04, sz + 0.001], [0, 0, 1], { d: 0.004, button: true });
    if (side > 0) B.add(D.quad('station-W1', 0.12, 0.12), M.decal(D.texture), at(cx, 1.36, Z + ctw / 2 + 0.0008));
  }

  // ---- the beam: an I-section along x on the caps, end plates, bolts down through its bottom flange into the caps
  const bh = 0.24, bb = 0.12, bL = 2 * half + 0.32;
  B.add(iBeam(bh, bb, 0.0062, 0.0098, 0.015, bL, { axis: 'x', bevel: 0.002 }), paint, at(X, beamY + bh / 2, Z));
  for (const ex of [-1, 1]) B.add(rbox(0.014, bh, bb + 0.02, { r: 0.002, seg: 2 }), paint, at(X + ex * (bL / 2 + 0.007), beamY + bh / 2, Z));
  for (const side of [-1, 1]) for (const ax of [-1, 1]) for (const az of [-1, 1]) bolt(B, M, [X + side * half + ax * 0.09, beamY + 0.0098, Z + az * 0.04], [0, 1, 0], { d: 0.02 });
  // its plate on the web's front
  B.add(D.quad('rating-gantry', 0.2, 0.1), M.decal(D.texture), at(X + 0.75, beamY + bh / 2, Z + 0.0031 + 0.0008));

  // ---- the pivot: a top plate bolted under the bottom flange, two cheek plates (rounded below), the pin through them on
  // the pivot, its head, nut and split pin, and the rope's thimble round it
  const tpT = 0.02, chT = 0.022, gap = 0.05;
  B.add(rbox(0.26, tpT, 0.16, { r: 0.003, seg: 2 }), paint, at(X, beamY - tpT / 2, Z));
  for (const ax of [-1, 1]) for (const az of [-1, 1]) bolt(B, M, [X + ax * 0.1, beamY - tpT, Z + az * 0.05], [0, -1, 0], { d: 0.018 });
  {
    // a cheek: 0.13 wide (z), from the top plate down to 0.055 under the pin, its bottom a half round about the pin
    const top = beamY - tpT, rr = 0.065, h = top - pv[1];
    const pts = [[-rr, -rr], [rr, -rr], [rr, h], [-rr, h]];
    for (const sx of [-1, 1]) {
      const g = extrude(outline(pts, [rr * 0.98, rr * 0.98, 0.004, 0.004], { seg: 8 }), chT, { bevel: 0.003, seg: 2 });
      // (the outline in (z, y) about the pin, extruded along x: chT thick)
      g.rotateY(Math.PI / 2);
      B.add(g, paint, at(X + sx * (gap / 2 + chT) - (sx < 0 ? 0 : chT), pv[1], Z));
      weldLine(B, weld, [[X + sx * (gap / 2 + chT + 0.003), top - 0.002, Z - rr + 0.01], [X + sx * (gap / 2 + chT + 0.003), top - 0.002, Z + rr - 0.01]], 0.004);
    }
    // the pin along x through both cheeks, a head one side, a nut and a split pin the other
    const pinR = 0.02, pinL = gap + 2 * chT + 0.05;
    B.add(lathe([[pinR, 0], [pinR, pinL]], { sides: 32, axis: 'x' }), M.zinc, at(X - pinL / 2, pv[1], Z));
    B.add(hexPrism(0.05, 0.018), M.zinc, at(X - gap / 2 - chT - 0.018, pv[1], Z, 0, 0, -Math.PI / 2));
    B.add(hexPrism(0.05, 0.02), M.zinc, at(X + gap / 2 + chT, pv[1], Z, 0, 0, -Math.PI / 2));
    // (the split pin through a cross hole near the end: its eye standing proud of the pin's top)
    B.add(new THREE.TorusGeometry(0.008, 0.0025, 6, 14), M.zinc, at(X + pinL / 2 - 0.0025, pv[1] + pinR + 0.004, Z, 0, Math.PI / 2, 0));
    // the thimble and the rope's eye round the pin, in the swing's plane (y, z)
    // (hung on the pin: the eye's inside resting on the pin's top)
    B.add(new THREE.TorusGeometry(0.034, 0.009, 10, 32), M.zinc, at(X, pv[1] + pinR - (0.034 - 0.009), Z, 0, Math.PI / 2, 0));
  }
  const statics = B.build(group, { name: station.id });
  const mounts = { pivot: [...pv], columns: [[X - half, 0, Z], [X + half, 0, Z]], plate: [X + 0.75, beamY + bh / 2, Z] };
  return {
    group, mounts,
    stats: { draws: statics.length, tris: Math.round(B.tris) },
    dispose() { group.traverse(o => o.geometry?.dispose()); group.removeFromParent(); },
  };
}
