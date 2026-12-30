// The hall the lab stands in: what is beyond the backdrop and above the line. A concrete-block hall (steel columns on a
// grid, painted block walls, the roof's girders) mostly in the dark: the shoot's light falls on the set; the hall shows
// by its few dim practical lamps (wall packs, each with its own pool on the wall), by the rigging the fixtures hang from
// (aluminium box truss over the line and in front of it, drop pipes), the cable trays along the walls, and the fragment
// net hung behind the targets. Dark stays dark: everything here is dark paint, galvanised steel or black net.
// Invented, chosen from photographs of test halls and studio stages; procedural (no maps).
//
//   const room = buildRoom(THREE, group, lab, { mat, worn, weather, black })   (weather: set.js's Daedala wear, or none)   -> { practicals, trussY, truss: [...] }
// The meshes go into `group` before set.js merges the set's meshes per material (a few draws for all of it).
import { vec2, vec3, float, mix, smoothstep, abs, fract, fwidth, max, min, positionWorld, normalWorld, dot, uv, mx_noise_float, mx_fractal_noise_float, step, length } from 'three/tsl';

// the hall's inside: its walls' faces (x from left to right, z from the back wall to the front, which has no wall) and
// the roof's height (H). stage/walk.js keeps the walking camera inside it
export const hallOf = lab => { const fl = lab.studio.floor; return { H: 10.5, back: -7.4, left: fl.min[0] - 13, right: fl.max[0] + 13, front: fl.max[2] + 10 }; };

export function buildRoom(THREE, group, lab, { mat, worn, weather = m => m, black }) {
  const S = lab.studio, fl = S.floor, B = S.backdrop;
  const add = (geo, m, x, y, z, parent = group) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; parent.add(o); return o; };
  const box = (w, h, d, m, x, y, z, parent) => add(new THREE.BoxGeometry(w, h, d), m, x, y, z, parent);
  const { H, back, left, right, front } = hallOf(lab);

  // ---------------------------------------------------------------- materials
  // (the steel's wear: dust on the girders' and trays' tops, grime, the roughness broken up; the truss's chords and
  // diagonals are thin tubes, all curvature, so no edge wear on them)
  const colPaint = weather(worn(mat(new THREE.MeshStandardNodeMaterial({ metalness: 0.35, roughness: 0.55, color: 0x2a3138 })), 0.8, 0.3), { kind: 'paint', scale: 2 });
  const galv = weather(worn(mat(new THREE.MeshStandardNodeMaterial({ metalness: 1, roughness: 0.42, color: 0x8d9298 })), 0.5, 0.25), { kind: 'metal', scale: 2 });
  const truss = weather(mat(new THREE.MeshStandardNodeMaterial({ metalness: 1, roughness: 0.3, color: 0xb9bdc3 })), { kind: 'metal', amount: { edge: 0, grime: 0.3, dust: 0.35, smudge: 0.2, breakup: 0.4 } });
  // the practicals: the walls' lamps, their positions (each a wall pack, sodium-warm, dim) and the normal they face
  const practicals = [
    [[-7, 4.2, back + 0.25], [0, 0, 1]], [[7, 4.2, back + 0.25], [0, 0, 1]], [[21, 4.2, back + 0.25], [0, 0, 1]],
    [[left + 0.25, 4.0, 2], [1, 0, 0]], [[right - 0.25, 4.0, 4], [-1, 0, 0]], [[right - 0.25, 4.0, -3], [-1, 0, 0]],
  ];
  // the block walls: 390 x 190 mm blocks in a stretcher bond, a grey-brown paint gone patchy, each lamp's pool on it
  // (analytic: a wall pack's flood, down and out from the lamp; the walls are the only thing the lamps light)
  const wallM = mat(new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.92 }));
  {
    const p = positionWorld, n = normalWorld, along = abs(n.x).greaterThan(0.5).select(p.z, p.x), up = p.y;
    const row = up.div(0.2).floor(), shift = fract(row.mul(0.5)).mul(0.4);
    const bx = abs(fract(along.add(shift).div(0.4)).sub(0.5)).mul(0.4), by = abs(fract(up.div(0.2)).sub(0.5)).mul(0.2);
    const wl = fwidth(along).add(0.004), mortar = max(smoothstep(wl, wl.mul(0.3), bx.sub(0.196).abs().min(bx)), smoothstep(wl, wl.mul(0.3), by.sub(0.096).abs().min(by)));
    const blk = mx_noise_float(vec3(along.add(shift).div(0.4).floor(), row, 3.0)).mul(0.5).add(0.5);
    const patch = mx_fractal_noise_float(vec3(along.mul(0.25), up.mul(0.25), 1.0), 4, 2.0, 0.55).mul(0.5).add(0.5);
    const col = vec3(0.105, 0.1, 0.092).mul(blk.mul(0.16).add(0.92)).mul(patch.mul(0.35).add(0.78)).mul(float(1).sub(mortar.mul(0.3)));
    wallM.colorNode = col;
    let pool = float(0);
    for (const [[x, y, z], [nx, , nz]] of practicals) {
      const d = vec3(x + nx * 0.15, y - 0.1, z + nz * 0.15).sub(p), d2 = dot(d, d).max(0.05), l = d.div(d2.sqrt());
      const cone = smoothstep(0.1, 0.75, dot(l.negate(), vec3(nx * 0.55, -0.83, nz * 0.55)));
      pool = pool.add(dot(l, n).max(0).mul(cone).div(d2));
    }
    wallM.emissiveNode = col.mul(pool.mul(2.2 / Math.PI)).mul(vec3(1.0, 0.72, 0.42));
  }
  // the floor beyond the slab is set.js's (it runs on past the slab and fades); the hall's walls stand on it
  const wallLen = right - left;
  box(wallLen, H, 0.3, wallM, (left + right) / 2, H / 2, back - 0.15);                    // the back wall
  box(0.3, H, front - back, wallM, left - 0.15, H / 2, (back + front) / 2);               // the left wall
  box(0.3, H, front - back, wallM, right + 0.15, H / 2, (back + front) / 2);              // the right wall

  // ---------------------------------------------------------------- the steel frame: columns on an 8 m grid, girders over
  const column = (x, z) => {
    // a wide-flange column (two flanges and a web), its base plate on a concrete plinth
    box(0.32, H, 0.018, colPaint, x, H / 2, z - 0.15); box(0.32, H, 0.018, colPaint, x, H / 2, z + 0.15); box(0.014, H, 0.3, colPaint, x, H / 2, z);
    box(0.5, 0.025, 0.5, colPaint, x, 0.2125, z);
    box(0.62, 0.2, 0.62, wallM, x, 0.1, z);
  };
  for (let x = left + 2; x <= right - 2; x += 8) column(x, back + 0.5);
  for (const z of [back + 8.5, back + 16.5]) { column(left + 0.5, z); column(right - 0.5, z); }
  // girders across the hall at the columns' heads, and a purlin line along the back
  for (let x = left + 2; x <= right - 2; x += 8) { box(0.2, 0.6, front - back, colPaint, x, H - 0.6, (back + front) / 2); }
  box(wallLen, 0.4, 0.2, colPaint, (left + right) / 2, H - 0.5, back + 0.5);

  // ---------------------------------------------------------------- the rigging: box truss (four chords, laced) and drops
  // 290 mm box truss: four 48 mm chords, diagonal lacing every 0.5 m on each face; hung on chain from the girders
  const trussRun = (x0, x1, y, z) => {
    const L = x1 - x0, cx = (x0 + x1) / 2, a = 0.145;
    for (const [dy, dz] of [[a, a], [a, -a], [-a, a], [-a, -a]]) add(new THREE.CylinderGeometry(0.024, 0.024, L, 10).rotateZ(Math.PI / 2), truss, cx, y + dy, z + dz);
    const n = Math.floor(L / 0.5), lace = new THREE.CylinderGeometry(0.009, 0.009, Math.hypot(0.5 / 1, 0.29), 6), Y = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < n; i++) {
      const x = x0 + (i + 0.5) * (L / n), s = i % 2 ? 1 : -1;
      for (const dz of [a, -a]) add(lace.clone(), truss, x, y, z + dz).quaternion.setFromUnitVectors(Y, new THREE.Vector3(0.5, 0.29 * s, 0).normalize());
      for (const dy of [a, -a]) add(lace.clone(), truss, x, y + dy, z).quaternion.setFromUnitVectors(Y, new THREE.Vector3(0.5, 0, 0.29 * s).normalize());
    }
    for (const x of [x0 + 0.6, x1 - 0.6]) add(new THREE.CylinderGeometry(0.006, 0.006, H - 0.9 - y, 6), galv, x, (y + H - 0.9) / 2, z);   // the chain hoists' chains
    return { x0, x1, y, z };
  };
  const trusses = [trussRun(fl.min[0] + 1, fl.max[0] - 1, 6.5, 0.3), trussRun(fl.min[0] + 3, fl.max[0] - 3, 6.8, 6.9), trussRun(-9.5, -1.5, 5.6, 3.4)];

  // ---------------------------------------------------------------- cable trays: galvanised ladder tray along the walls
  const tray = (x0, x1, y, z) => {
    const L = Math.abs(x1 - x0), c = (x0 + x1) / 2;
    box(L, 0.08, 0.02, galv, c, y, z - 0.15); box(L, 0.08, 0.02, galv, c, y, z + 0.15); box(L, 0.05, 0.22, black, c, y, z);   // the rails and the cables in it
    for (let x = Math.min(x0, x1); x < Math.max(x0, x1); x += 0.3) box(0.025, 0.012, 0.3, galv, x, y - 0.03, z);           // its rungs
  };
  tray(left + 1, right - 1, 6.2, back + 0.45);
  for (const x of [left + 0.45, right - 0.45]) { const L = front - back - 1, c = (front + back) / 2; box(0.02, 0.08, L, galv, x - 0.15, 6.2, c); box(0.02, 0.08, L, galv, x + 0.15, 6.2, c); box(0.22, 0.05, L, black, x, 6.2, c); }
  // cables down from the line truss to the fixtures' area behind the backdrop (seen above it)
  for (let x = fl.min[0] + 4; x < fl.max[0] - 3; x += 5.5) add(new THREE.CylinderGeometry(0.012, 0.012, 6.5 - 5.25, 6), black, x, (6.5 + 5.25) / 2, B.z - 0.25);

  // ---------------------------------------------------------------- the fragment net behind the targets
  // knotless polyester netting, 45 mm mesh, black, on a pipe from the line truss down to the floor behind the softboxes
  // (a filtered mesh: its threads go to an average where they are under a pixel, so it reads as a dark veil far off and
  // as netting close to)
  const first = lab.stations.find(s => !s.set)?.centre ?? [0, 0, 0], lineStations = lab.stations.filter(s => !s.set), last = lineStations[lineStations.length - 1].centre;
  const netM = mat(new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, metalness: 0, roughness: 0.8, color: 0x0e0f10 }));
  netM.userData.probes = true;   // (it reflects the dark hall, not the studio photograph: see-through, but takes the probes)
  {
    const q = uv(), wNet = last[0] - first[0] + 2.6, hNet = 4.6, mesh = 0.045, thread = 0.0035;
    const gx = q.x.mul(wNet).div(mesh), gy = q.y.mul(hNet).div(mesh);
    // a thread's coverage across one axis: sharp where a cell spans several pixels, its average (thread / mesh) where the
    // cells are under a pixel or two
    const cov = g => { const w = fwidth(g).max(1e-4), t = thread / mesh, dl = abs(fract(g.add(0.5)).sub(0.5)); return mix(smoothstep(w.mul(0.5).add(t / 2), float(t / 2).sub(w.mul(0.5)), dl), float(t * 1.6), smoothstep(0.3, 0.8, w)); };
    const sag = smoothstep(0.0, 0.08, q.y).mul(smoothstep(1.0, 0.96, q.y));
    netM.opacityNode = max(cov(gx), cov(gy)).mul(0.9).mul(sag.mul(0.3).add(0.7));
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(wNet, hNet, 1, 1), netM);
    plane.position.set((first[0] + last[0]) / 2, hNet / 2, B.z + 0.75); plane.renderOrder = -1; group.add(plane);
    add(new THREE.CylinderGeometry(0.02, 0.02, wNet + 0.3, 10).rotateZ(Math.PI / 2), galv, (first[0] + last[0]) / 2, hNet + 0.03, B.z + 0.75);
    for (const x of [first[0] - 1.3, last[0] + 1.3]) add(new THREE.CylinderGeometry(0.005, 0.005, 6.5 - hNet, 6), galv, x, (6.5 + hNet) / 2, B.z + 0.75);
  }

  // ---------------------------------------------------------------- the practical lamps' bodies (emissive faces)
  const lampFace = mat(new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(1.0, 0.62, 0.3).multiplyScalar(5.5), fog: false }));
  for (const [[x, y, z], [nx, , nz]] of practicals) {
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = Math.atan2(nx, nz); group.add(g);
    box(0.34, 0.26, 0.16, colPaint, 0, 0, 0.0, g);
    const f = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.12), lampFace); f.position.set(0, -0.05, 0.081); f.rotation.x = -0.5; g.add(f);
  }
  void vec2; void step; void length;
  return { practicals, trusses, lampFace };
}
