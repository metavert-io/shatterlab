// A tear station's fixture (set.js's tear stations): the sheet held at its edges in a square aluminium frame (in the
// plane x = the station's centre), knurled thumb screws along its bars (red knobs on the side the ball comes from, the
// tour camera's, their nuts behind), on a T-slot post with a cross foot on levelling feet. The frame's bars are where
// set.js's were and as deep (30 mm in x, 35 mm wide; their inner faces the opening's edge, flat across the sheet's plane
// and into its corners, where the bake pins the sheet); the bakes' points never leave the opening (every point of the
// three tear bakes at every frame), so all that is added lies outside it. Sizes chosen from photographs of
// sheet-clamping fixtures; invented.
//   const t = create(THREE, { station, maps, probes })  -> { group, stats, dispose() }
import { use, Batch, rbox, lathe, hexPrism, at, sidesFor } from './geo.js';
import { propMaterials } from './mats.js';
import { extrusion } from './stand.js';

export function create(THREE, { station, maps = {}, probes = null } = {}) {
  use(THREE);
  const M = propMaterials(THREE, { maps, probes }), B = new Batch(), group = new THREE.Group(); group.name = `props:tear:${station.id}`;
  const a = station.set.size, f = 0.035, d = 0.03, c = station.centre, x = c[0], y = c[1], z = c[2], h = a / 2;
  // the frame's four bars (rounded 1.5 mm at their faces' edges, the inner faces flat over the sheet's plane; the side
  // bars 3 mm into the top and bottom ones, so the opening's corners stay square)
  const bar = (ly, lz, py, pz) => B.add(rbox(d, ly, lz, { r: 0.0015, seg: 2 }), M.aluminium, at(x, py, pz));
  bar(f, a + 2 * f, y + h + f / 2, z); bar(f, a + 2 * f, y - h - f / 2, z);
  bar(a + 0.006, f, y, z - h - f / 2); bar(a + 0.006, f, y, z + h + f / 2);
  // the thumb screws: three along each bar, its middle line; a knurled red knob on a washer on the -x face (the ball's
  // side, the camera's), a nut on the +x face
  const knob = lathe([[0, 0], [0.0068, 0, 0.0008], [0.0068, 0.008, 0.0015], [0.004, 0.0095, 0.001], [0, 0.0098]], { sides: sidesFor(0.0068), seg: 1, axis: 'x' });
  const washer = lathe([[0.0025, 0], [0.0058, 0], [0.0058, 0.0009], [0.0025, 0.0009], [0.0025, 0]], { sides: sidesFor(0.0058), axis: 'x' });
  const screw = (py, pz) => {
    B.add(washer.clone(), M.zinc, at(x - d / 2, py, pz, 0, Math.PI, 0));
    B.add(knob.clone(), M.knob, at(x - d / 2 - 0.0009, py, pz, 0, Math.PI, 0));
    B.add(hexPrism(0.008, 0.0045, { bevel: 0.0005, corner: 0.0005 }), M.blackOxide, at(x + d / 2, py, pz, 0, 0, -Math.PI / 2));
  };
  for (const t of [-a / 3, 0, a / 3]) { screw(y + h + f / 2, z + t); screw(y - h - f / 2, z + t); screw(y + t, z - h - f / 2); screw(y + t, z + h + f / 2); }
  // the post: a 40 mm T-slot from the foot to the frame's bottom bar, a block at its head under the bar
  const top = y - h - f, foot = 0.008 + 0.04;
  extrusion(B, M, 0.04, top - 0.012 - foot, [x, (foot + top - 0.012) / 2, z], 'y');
  B.add(rbox(0.05, 0.012, 0.05, { r: 0.002, seg: 2 }), M.hardAnodised, at(x, top - 0.006, z));
  // the foot: two T-slot extrusions crossing, a levelling foot under each end (a rubber pad, a hex)
  extrusion(B, M, 0.04, 0.36, [x, 0.008 + 0.02, z], 'x'); extrusion(B, M, 0.04, 0.36, [x, 0.008 + 0.02, z], 'z');
  for (const [dx, dz] of [[-0.16, 0], [0.16, 0], [0, -0.16], [0, 0.16]]) {
    B.add(lathe([[0, 0], [0.016, 0, 0.002], [0.016, 0.005, 0.002], [0.006, 0.006], [0, 0.006]], { sides: sidesFor(0.016), seg: 1 }), M.rubber, at(x + dx, 0, z + dz));
    B.add(hexPrism(0.013, 0.004), M.zinc, at(x + dx, 0.006, z + dz));
  }
  const meshes = B.build(group, { name: `tear:${station.id}` });
  return { group, stats: { draws: meshes.length, tris: Math.round(B.tris) }, dispose() { group.traverse(o => o.geometry?.dispose()); group.removeFromParent(); } };
}
