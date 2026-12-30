// The racking rig: a reaction frame for pushing a wall sideways at its top. A base plate held down by anchor bolts, two
// rolled I-section columns on gusseted base plates, a top beam bolted onto their caps with knee gussets, a tie-rod
// hydraulic cylinder bolted to the left column's inner flange (its rod, a load cell and a pusher plate against the wall's
// top beam, hoses down the column), a displacement transducer on a bracket off the right column touching the top beam's
// other end, and a chain hoist parked on the top beam (for lifting walls in). Invented throughout.
//
// Places and sizes are set.js's racking: the columns' middles 0.42 m beyond the wall's ends, 0.16 m sections,
// overall + 0.35 m tall, the top beam on them; the base 1.2 m longer than the wall, its top at 0.04 m (the wall's foot);
// the cylinder's axis at overall - 0.075 m, its pusher at the wall's left end.
//
//   const r = create(THREE, { station, maps, probes })  -> { group, mounts, dispose(), stats }
// mounts: { ram: the pusher's face, transducer: its tip, hoist: its hook, columns: [left, right] tops }
import { use, Batch, rbox, extrude, outline, rect, circle, lathe, iBeam, hexPrism, tube, at } from './geo.js';
import { propMaterials } from './mats.js';
import { propDecals } from './decals.js';
import { bolt, anchor, capScrew, fitting, hose, gusset, weldLine } from './hardware.js';

const FRAME = 0x24476a, BARREL = 0x141517, HOIST = 0xc9a227;

export function create(THREE, { station, maps = {}, probes = null } = {}) {
  use(THREE);
  const M = propMaterials(THREE, { maps, probes, at: station.centre }), D = propDecals(THREE);
  const c = station.centre, S = station.set, [w] = S.size, oh = S.overall;
  const X = c[0], Z = c[2], xl = X - w / 2 - 0.42, xr = X + w / 2 + 0.42;
  const group = new THREE.Group(); group.name = `props:racking:${station.id}`;
  const B = new Batch(), paint = M.paint(FRAME), dark = M.paint(BARREL, { rough: 0.5 }), yellow = M.paint(HOIST, { rough: 0.45 });

  // ---- the base plate (its top the wall's foot), chamfered round, anchored along both sides; its holes' bolts
  const bL = w + 1.2, bD = 0.7, bT = 0.04;
  B.add(extrude(outline(rect(bL, bD), 0.02, { seg: 2 }), bT, { bevel: 0.004, seg: 2, axis: 'y' }), paint, at(X, 0, Z, 0, 0, 0));
  for (let i = 0; i < 6; i++) for (const sz of [-1, 1]) { const x = X - bL / 2 + 0.12 + i * (bL - 0.24) / 5; if (Math.abs(x - xl) < 0.25 || Math.abs(x - xr) < 0.25) continue; anchor(B, M, [x, bT, Z + sz * (bD / 2 - 0.05)], { d: 0.02 }); }
  // hazard tape along the base's front edge, either side of the wall
  for (const [x0, x1] of [[X - bL / 2 + 0.06, xl - 0.22], [xr + 0.22, X + bL / 2 - 0.06]]) if (x1 > x0) B.add(D.quad('tape', x1 - x0, 0.03), M.decal(D.texture), at((x0 + x1) / 2, bT + 0.0006, Z + bD / 2 - 0.022, -Math.PI / 2, 0, 0));

  // ---- the columns on their base plates: web to the front, flanges across x (the inner flange takes the cylinder)
  const cy0 = bT + 0.03, colTop = oh + 0.35, colH = colTop - cy0;
  for (const [cx, side] of [[xl, -1], [xr, 1]]) {
    B.add(iBeam(0.16, 0.16, 0.008, 0.013, 0.015, colH, { axis: 'y', bevel: 0.002 }), paint, at(cx, cy0 + colH / 2, Z, 0, Math.PI / 2, 0));
    B.add(rbox(0.4, 0.03, 0.4, { r: 0.004, seg: 2 }), paint, at(cx, bT + 0.015, Z));
    for (const ax of [-1, 1]) for (const az of [-1, 1]) anchor(B, M, [cx + ax * 0.155, cy0, Z + az * 0.155], { d: 0.022 });
    for (const ax of [-1, 1]) { gusset(B, paint, [cx + ax * 0.08, cy0, Z], [ax, 0, 0], 0.11, 0.2, 0.012); weldLine(B, M.weld(FRAME), [[cx + ax * 0.081, cy0 + 0.004, Z - 0.075], [cx + ax * 0.081, cy0 + 0.004, Z + 0.075]], 0.004); }
    // a cap plate on top, the top beam bolted down onto it through its bottom flange
    B.add(rbox(0.22, 0.02, 0.22, { r: 0.003, seg: 2 }), paint, at(cx, colTop + 0.01, Z));
    // knees: gussets under the top beam on the inside, in the frame's plane
    gusset(B, paint, [cx - side * 0.08, colTop + 0.02, Z], [-side, 0, 0], 0.2, 0.2, 0.012, true);
    void side;
  }
  // ---- the top beam: an I-section along x on the caps, end plates, bolts through its bottom flange into the caps
  const tbY = colTop + 0.02, tbH = 0.14, tbL = xr - xl + 0.24;
  B.add(iBeam(tbH, 0.16, 0.007, 0.011, 0.012, tbL, { axis: 'x', bevel: 0.0018 }), paint, at(X, tbY + tbH / 2, Z));
  for (const ex of [-1, 1]) B.add(rbox(0.012, tbH, 0.16, { r: 0.002, seg: 2 }), paint, at(X + ex * (tbL / 2 + 0.006), tbY + tbH / 2, Z));
  for (const cx of [xl, xr]) for (const ax of [-1, 1]) for (const az of [-1, 1]) bolt(B, M, [cx + ax * 0.055, tbY + 0.011, Z + az * 0.055], [0, 1, 0], { d: 0.018 });

  // ---- the cylinder on the left column's inner flange: a mounting flange with bolts, square caps, the barrel, tie
  // rods, the rod, a load cell and the pusher at the wall's end
  const ay = oh - 0.075, f0 = xl + 0.08, wallX = X - w / 2;
  const flT = 0.025, capT = 0.03, capW = 0.17, barL = 0.12;
  B.add(rbox(flT, 0.22, 0.22, { r: 0.003, seg: 2 }), dark, at(f0 + flT / 2, ay, Z));
  for (const sy of [-1, 1]) for (const sz of [-1, 1]) bolt(B, M, [f0 + flT, ay + sy * 0.09, Z + sz * 0.09], [1, 0, 0], { d: 0.014 });
  const k0 = f0 + flT;
  B.add(rbox(capT, capW, capW, { r: 0.004, seg: 2 }), dark, at(k0 + capT / 2, ay, Z));
  B.add(lathe([[0.072, 0], [0.072, barL]], { sides: 48, axis: 'x' }), dark, at(k0 + capT, ay, Z));
  B.add(rbox(capT, capW, capW, { r: 0.004, seg: 2 }), dark, at(k0 + capT * 1.5 + barL, ay, Z));
  const k1 = k0 + capT * 2 + barL;
  for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    B.add(lathe([[0.008, 0], [0.008, k1 - k0 + 0.02]], { sides: 12, axis: 'x' }), M.zinc, at(k0 - 0.002, ay + sy * 0.065, Z + sz * 0.065));
    B.add(hexPrism(0.019, 0.012), M.zinc, at(k1, ay + sy * 0.065, Z + sz * 0.065, 0, 0, -Math.PI / 2));
  }
  // the gland and wiper, the chrome rod, the load cell, the pusher plate against the wall's top beam
  B.add(lathe([[0.04, 0], [0.058, 0, 0.002], [0.058, 0.02, 0.002], [0.04, 0.02]], { sides: 40, axis: 'x' }), M.machined, at(k1, ay, Z));
  B.add(lathe([[0.0402, 0.02], [0.046, 0.02, 0.0015], [0.046, 0.026, 0.001], [0.0402, 0.026]], { sides: 40, axis: 'x' }), M.rubber, at(k1, ay, Z));
  const lcW = 0.05, padT = 0.02, rodL = wallX - padT - lcW - (k1 + 0.026);
  B.add(lathe([[0.04, 0], [0.04, rodL + 0.004]], { sides: 40, axis: 'x' }), M.chrome, at(k1 + 0.024, ay, Z));
  const lc0 = wallX - padT - lcW;
  B.add(lathe([[0, 0], [0.062, 0, 0.003], [0.062, lcW, 0.003], [0, lcW]], { sides: 48, axis: 'x' }), M.stainless, at(lc0, ay, Z));
  B.add(lathe([[0, 0], [0.007, 0, 0.001], [0.007, 0.02, 0.001], [0, 0.02]], { sides: 12 }), M.blackOxide, at(lc0 + lcW / 2, ay + 0.06, Z));
  B.add(rbox(padT, 0.13, 0.13, { r: 0.003, seg: 2 }), M.machined, at(wallX - padT / 2, ay, Z));
  for (const sy of [-1, 1]) for (const sz of [-1, 1]) capScrew(B, M, [wallX - padT, ay + sy * 0.045, Z + sz * 0.045], [-1, 0, 0], { d: 0.008 });
  // the load cell's cable, a loop up and back to the column
  B.add(tube([[lc0 + lcW / 2, ay + 0.08, Z], [lc0 + lcW / 2 - 0.02, ay + 0.16, Z + 0.03], [k1 - 0.05, ay + 0.17, Z + 0.1], [f0 + 0.01, ay + 0.12, Z + 0.1], [xl + 0.02, ay + 0.02, Z + 0.09], [xl + 0.02, 0.2, Z + 0.09], [xl + 0.06, bT + 0.006, Z + 0.25]], 0.0035, { sides: 8, steps: 90 }), M.cable);
  // the hoses from the caps' ports, down the column to the floor and off toward the power unit
  for (const [px, k] of [[k0 + capT / 2, 0], [k1 - capT / 2, 1]]) {
    fitting(B, M, [px, ay + capW / 2, Z + 0.03], [0, 1, 0], { d: 0.018 });
    hose(B, M, [[px, ay + capW / 2 + 0.06, Z + 0.03], [px - 0.02 - k * 0.05, ay + capW / 2 + 0.14, Z + 0.06], [xl - 0.02 + k * 0.03, ay + 0.1, Z + 0.14], [xl - 0.06 + k * 0.03, ay - 0.4, Z + 0.15], [xl - 0.09 + k * 0.03, 0.35, Z + 0.16], [xl - 0.2 + k * 0.03, bT + 0.012, Z + 0.3], [xl - 0.7, bT + 0.012, Z + 0.45 + k * 0.04]], 0.009);
  }
  B.add(D.quad('warn-pressure', 0.12, 0.06), M.decal(D.texture), at(k0 + capT + barL / 2, ay, Z + 0.0725 + 0.0004));
  B.add(D.quad('station-R1', 0.07, 0.07), M.decal(D.texture), at(xl, 1.05, Z + 0.0045));
  B.add(D.quad('rating', 0.1, 0.05), M.decal(D.texture), at(xr, 0.7, Z + 0.0045));

  // ---- the displacement transducer: a bracket off the right column, its body along x, the tip on the top beam's end
  const ex = X + w / 2, ty = oh - 0.06;
  B.add(rbox(0.012, 0.06, 0.06, { r: 0.002, seg: 2 }), M.anodised, at(xr - 0.08 - 0.006, ty, Z));
  for (const sy of [-1, 1]) capScrew(B, M, [xr - 0.092, ty + sy * 0.018, Z], [-1, 0, 0], { d: 0.005 });
  B.add(rbox(xr - 0.092 - (ex + 0.14), 0.03, 0.02, { r: 0.002, seg: 2 }), M.anodised, at((xr - 0.092 + ex + 0.14) / 2, ty, Z + 0.03));
  B.add(lathe([[0, 0], [0.011, 0, 0.001], [0.011, 0.12, 0.001], [0, 0.12]], { sides: 20, axis: 'x' }), M.stainless, at(ex + 0.02, ty, Z + 0.03));
  B.add(lathe([[0, 0], [0.003, 0], [0.003, 0.02], [0.0045, 0.022, 0.001], [0, 0.026]], { sides: 12, axis: 'x' }), M.chrome, at(ex + 0.02, ty, Z + 0.03, 0, Math.PI, 0));
  B.add(tube([[ex + 0.14, ty, Z + 0.03], [ex + 0.17, ty - 0.03, Z + 0.06], [xr - 0.1, ty - 0.2, Z + 0.1], [xr - 0.09, 0.3, Z + 0.1], [xr, bT + 0.006, Z + 0.3]], 0.0025, { sides: 6, steps: 60 }), M.cable);

  // ---- the chain hoist, parked on the top beam's right: a beam clamp, the hoist's body, the load chain to its hook,
  // the hand chain's loop hanging down
  const hx = xr - 0.4, hy = tbY;
  B.add(rbox(0.2, 0.03, 0.2, { r: 0.004, seg: 2 }), yellow, at(hx, hy - 0.02, Z));
  for (const sz of [-1, 1]) B.add(rbox(0.02, 0.05, 0.05, { r: 0.003, seg: 2 }), yellow, at(hx, hy - 0.05, Z + sz * 0.07));
  B.add(new THREE.TorusGeometry(0.022, 0.006, 8, 20), M.zinc, at(hx, hy - 0.085, Z, 0, Math.PI / 2, 0));
  const hb = hy - 0.24;
  B.add(rbox(0.13, 0.18, 0.16, { r: 0.02, seg: 3 }), yellow, at(hx, hb, Z));
  B.add(lathe([[0, 0], [0.07, 0, 0.006], [0.07, 0.04, 0.006], [0, 0.04]], { sides: 32, axis: 'z' }), yellow, at(hx, hb + 0.02, Z + 0.08));
  // (each link a torus stretched long, its wire four faces round and the link ten: at 5 to 7 mm of wire, a few pixels)
  const chain = (x0, y0, z0, n, pitch, wire, R) => { for (let i = 0; i < n; i++) B.add(new THREE.TorusGeometry(R, wire, 4, 10), M.blackOxide, at(x0, y0 - i * pitch, z0, 0, (i % 2) * Math.PI / 2, 0).multiply(new THREE.Matrix4().makeScale(1, 1.6, 1))); };
  chain(hx, hb - 0.1, Z, 8, 0.022, 0.0035, 0.009);
  // the hook
  B.add(lathe([[0, 0], [0.02, 0, 0.004], [0.02, 0.035, 0.004], [0, 0.035]], { sides: 20 }), yellow, at(hx, hb - 0.29, Z));
  const hook = []; for (let i = 0; i <= 16; i++) { const a = -0.6 + i / 16 * 4.3; hook.push([hx + 0.035 * Math.sin(a), hb - 0.35 - 0.035 * Math.cos(a) + (i < 3 ? (3 - i) * 0.012 : 0), Z]); }
  B.add(tube(hook, 0.008, { sides: 10, steps: 40 }), M.paint(0xb3261e, { rough: 0.45 }));
  // the hand chain: two strands down from the wheel to a loop at about 1.1 m
  for (const dz of [0.065, 0.095]) chain(hx + 0.05, hb + 0.02, Z + dz, 34, 0.018, 0.0025, 0.007);

  const statics = B.build(group, { name: station.id });
  const mounts = { ram: [wallX, ay, Z], transducer: [ex, ty, Z + 0.03], hoist: [hx, hb - 0.35, Z], columns: [[xl, colTop, Z], [xr, colTop, Z]] };
  void circle; void weldLine;
  return {
    group, mounts,
    stats: { draws: statics.length, tris: Math.round(B.tris) },
    dispose() { group.traverse(o => o.geometry?.dispose()); group.removeFromParent(); },
  };
}
