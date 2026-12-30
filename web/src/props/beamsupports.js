// The beam's two supports (bonds/beam.js: the bake's meta.supports, the blocks the beam rests on): each block as it was
// (the same box: the beam bears on its top face) in the presses' blue over a cast skin, its top face machined bare, two
// ribs on each face across the beam's line (x), and under it what it stands on: a pedestal down to the drop tower's base
// plate (set.js: 30 mm thick on the floor), a foot plate and four anchor bolts. Where the bake's pieces go (none under the
// blocks, none within 16 mm of a rib, the nearest to a foot plate 29.5 mm: every vertex of its pieces at every frame),
// nothing added is reached. Colours and finishes chosen from photographs of test rigs.
//   const s = create(THREE, { supports, base, maps, probes, at })  -> { group, stats, dispose() }
import { use, Batch, rbox, at as place } from './geo.js';
import { propMaterials } from './mats.js';
import { anchor } from './hardware.js';

export function create(THREE, { supports, base = 0.03, maps = {}, probes = null, at = null } = {}) {
  use(THREE);
  const M = propMaterials(THREE, { maps, probes, at }), B = new Batch(), group = new THREE.Group(); group.name = 'props:beam-supports';
  const iron = M.cast(0x24476a, { key: 'beam' });
  for (const sp of supports) {
    const [x, y, z] = sp.centre, [hx, hy, hz] = sp.half, y0 = y - hy;
    // the block (as it was)
    B.add(new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2), iron, place(x, y, z));
    // two ribs on each x face, 6 mm proud, short of the top face by 20 mm
    for (const sx of [-1, 1]) for (const dz of [-0.05, 0.05]) B.add(rbox(0.006, hy * 2 - 0.02, 0.012, { r: 0.0015, seg: 2 }), iron, place(x + sx * (hx + 0.003), y - 0.01, z + dz));
    // the pedestal, the foot plate, its four anchor bolts
    const fy = base + 0.012;
    B.add(rbox(0.12, y0 - fy, 0.16, { r: 0.004, seg: 2 }), iron, place(x, (fy + y0) / 2, z));
    B.add(rbox(0.15, 0.012, 0.19, { r: 0.002, seg: 2 }), iron, place(x, base + 0.006, z));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) anchor(B, M, [x + sx * 0.06, fy, z + sz * 0.08], { d: 0.01 });
  }
  const meshes = B.build(group, { name: 'beam-supports' });
  return { group, stats: { draws: meshes.length, tris: Math.round(B.tris) }, dispose() { group.traverse(o => o.geometry?.dispose()); group.removeFromParent(); } };
}
