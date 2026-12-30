// The air cannon: a seamless steel barrel (the bore showing at a rounded muzzle crown), split clamp collars with their
// bolts, a flanged breech bolted to a ball valve with a lever handle, a solenoid, a 63 mm gauge (an invented 0-16 bar
// dial), and the pressure tank behind it: a welded shell with semi-ellipsoidal heads (their girth welds and a long seam
// as beads), a relief valve, a drain, the maker's plate (invented). The carriage: two A-frames of square tube with U-bolt
// saddles under the barrel, a saddle stand under the tank, a base plate clamped to the rail.
//
// Places and sizes are set.js's cannon: the muzzle at cannon.muzzle, the barrel cannon.barrelLength long
// along the aim (raised cannon.elevationDeg), its bore cannon.bore, the breech, valve and tank behind it where set.js
// had them, the carriage on the rail (lab.studio.rail).
//
//   const k = create(THREE, { cannon, rail, maps, probes })  -> { group, barrel (the barrel's group: its frame is the aim's,
//   x along the aim, the muzzle at 0), mounts: { muzzle, gauge, valve, tankPlate }, dispose(), stats }
import { use, Batch, rbox, extrude, outline, rect, lathe, hexPrism, tube, at } from './geo.js';
import { propMaterials } from './mats.js';
import { propDecals } from './decals.js';
import { bolt, capScrew, fitting, weldLine } from './hardware.js';

const TANK = 0x8a1a12;   // the tank's red (set.js's)

export function create(THREE, { cannon: C, rail, maps = {}, probes = null } = {}) {
  use(THREE);
  const M = propMaterials(THREE, { maps, probes }), D = propDecals(THREE);
  const group = new THREE.Group(); group.name = 'props:cannon';
  const mz = C.muzzle, el = C.elevationDeg * Math.PI / 180, L = C.barrelLength, rb = C.bore / 2, ro = 0.038;
  // the barrel's frame: at the muzzle, x along the aim (built in it, then turned)
  const B = new Batch(), red = M.paint(TANK, { rough: 0.42 }), black = M.paint(0x15171a, { rough: 0.5 });
  const AX = 'x';
  // the tube: up the outside to the crown, across it, into the bore (its normals inward)
  B.add(lathe([[ro, -L], [ro, 0, 0.003], [rb, 0, 0.0015], [rb, -0.4]], { sides: 48, axis: AX, seg: 3 }), M.machined, null);
  // collars: split rings, two lugs at the top with a bolt through
  for (const x of [-0.05, -0.62, -1.2]) {
    B.add(lathe([[ro, -0.025], [0.046, -0.025, 0.0025], [0.046, 0.025, 0.0025], [ro, 0.025]], { sides: 40, axis: AX }), black, at(x, 0, 0));
    for (const sz of [-1, 1]) B.add(rbox(0.04, 0.026, 0.008, { r: 0.0015, seg: 2 }), black, at(x, 0.052, sz * 0.006));
    bolt(B, M, [x, 0.052, 0.01], [0, 0, 1], { d: 0.008 });
    B.add(hexPrism(0.012, 0.0065), M.blackOxide, at(x, 0.052, -0.01, -Math.PI / 2, 0, 0));
  }
  // the breech: a flange on the barrel bolted to the valve's flange (six bolts), the breech body between
  const xb = -L;
  B.add(lathe([[ro, -0.16], [0.06, -0.16, 0.003], [0.06, 0, 0.003], [ro, 0]], { sides: 48, axis: AX }), black, at(xb, 0, 0));
  for (const x0 of [xb - 0.16, xb + 0.0]) B.add(lathe([[0.03, -0.018], [0.082, -0.018, 0.002], [0.082, 0, 0.002], [0.03, 0]], { sides: 48, axis: AX }), black, at(x0, 0, 0));
  for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + 0.3; bolt(B, M, [xb, Math.cos(a) * 0.068, Math.sin(a) * 0.068], [1, 0, 0], { d: 0.009 }); }
  // the valve: a ball valve's body, its stem and lever (a red-coated bar with a grip), a solenoid on the side
  const xv = -L - 0.22;
  B.add(rbox(0.12, 0.11, 0.11, { r: 0.012, seg: 3 }), M.yellowZinc, at(xv, 0, 0));
  for (const sx of [-1, 1]) B.add(lathe([[0, 0], [0.045, 0, 0.003], [0.045, 0.02, 0.003], [0, 0.02]], { sides: 40, axis: AX }), M.yellowZinc, at(xv + sx * 0.06 - (sx < 0 ? 0.02 : 0), 0, 0));
  B.add(lathe([[0, 0], [0.012, 0, 0.001], [0.012, 0.03, 0.001], [0, 0.03]], { sides: 16 }), M.zinc, at(xv, 0.055, 0));
  B.add(hexPrism(0.02, 0.008), M.zinc, at(xv, 0.085, 0));
  B.add(rbox(0.2, 0.006, 0.022, { r: 0.002, seg: 2 }), M.paint(0xb3261e, { rough: 0.45 }), at(xv - 0.09, 0.09, 0.0, 0, 0, -0.05));
  B.add(rbox(0.08, 0.014, 0.03, { r: 0.006, seg: 3 }), M.rubber, at(xv - 0.165, 0.086, 0, 0, 0, -0.05));
  B.add(rbox(0.06, 0.07, 0.05, { r: 0.004, seg: 2 }), M.anodised, at(xv + 0.01, -0.01, 0.08));
  B.add(lathe([[0, 0], [0.014, 0, 0.002], [0.014, 0.02, 0.002], [0, 0.02]], { sides: 20, axis: 'z' }), M.rubber, at(xv + 0.01, -0.01, 0.105));
  B.add(tube([[xv + 0.01, -0.01, 0.125], [xv + 0.02, -0.06, 0.17], [xv + 0.1, -0.3, 0.2], [xv + 0.3, -mz[1] + rail.height + 0.01, 0.35], [xv + 0.9, -mz[1] + rail.height + 0.01, 0.6]], 0.004, { sides: 8, steps: 60 }), M.cable);
  // the gauge on a stem up from the valve, its dial an invented 0-16 bar face
  const gp = [xv + 0.02, 0.14, 0.03];
  B.add(lathe([[0.006, 0], [0.006, 0.06]], { sides: 12 }), M.yellowZinc, at(xv + 0.02, 0.055, 0.03));
  B.add(hexPrism(0.014, 0.01), M.yellowZinc, at(xv + 0.02, 0.07, 0.03));
  B.add(lathe([[0, 0], [0.034, 0, 0.004], [0.034, 0.028, 0.003], [0.031, 0.03, 0.001], [0.031, 0.026], [0, 0.026]], { sides: 40, axis: 'z' }), M.zinc, at(gp[0], gp[1], gp[2] - 0.014));
  B.add(D.quad('gauge-16', 0.058, 0.058), M.decal(D.texture), at(gp[0], gp[1], gp[2] + 0.0125));
  // a port on the valve's side for the supply hose (set.js's hose ends there)
  fitting(B, M, [xv, -0.05, 0.055], [0, 0, 1], { d: 0.016 });

  // the tank: a shell and two semi-ellipsoidal heads (2:1 would be a quarter of the diameter deep; set.js's were 0.056 m:
  // kept), the girth welds as beads in the profile, a long seam underneath, a relief valve on top, a drain under
  const xt = -L - 0.64, R = 0.16, half = 0.35, hd = 0.056, prof = [[0, -half - hd]];
  for (let i = 1; i <= 10; i++) { const a = i / 10 * Math.PI / 2; prof.push([R * Math.sin(a), -half - hd * Math.cos(a)]); }
  // (each girth weld: a bead 6 mm wide standing 1.5 mm proud)
  prof.push([R + 0.0015, -half + 0.003], [R, -half + 0.006], [R, half - 0.006], [R + 0.0015, half - 0.003]);
  for (let i = 10; i >= 1; i--) { const a = i / 10 * Math.PI / 2; prof.push([R * Math.sin(a), half + hd * Math.cos(a)]); }
  prof.push([0, half + hd]);
  B.add(lathe(prof, { sides: 56, axis: AX }), red, at(xt, 0, 0));
  weldLine(B, M.weld(TANK), [[xt - half, -R - 0.0005, 0], [xt + half, -R - 0.0005, 0]], 0.003);
  B.add(lathe([[0, 0], [0.016, 0, 0.002], [0.016, 0.02, 0.002], [0.01, 0.028], [0.01, 0.05, 0.002], [0.014, 0.05, 0.001], [0.014, 0.06, 0.002], [0, 0.064]], { sides: 20 }), M.yellowZinc, at(xt - 0.15, R - 0.004, 0));
  B.add(new THREE.TorusGeometry(0.012, 0.002, 6, 16), M.yellowZinc, at(xt - 0.15, R + 0.07, 0, 0, Math.PI / 2, 0));
  B.add(lathe([[0, 0], [0.012, 0, 0.002], [0.012, 0.025, 0.002], [0, 0.025]], { sides: 16 }), M.yellowZinc, at(xt + 0.2, -R + 0.004, 0, Math.PI, 0, 0));
  // the maker's plate and a pressure warning on the tank's camera side, bent round the shell
  B.add(wrapX(D.quad('plate-cannon', 0.15, 0.05, 12), R + 0.0006), M.decal(D.texture), at(xt + 0.05, 0, 0, -0.35, 0, 0));
  B.add(wrapX(D.quad('warn-pressure', 0.1, 0.05, 8), R + 0.0006), M.decal(D.texture), at(xt - 0.17, 0, 0, -0.35, 0, 0));
  const barrelParts = B;

  // ---- the carriage, in the room's frame: A-frames under the barrel at its stations, a saddle stand under the tank,
  // the base plate clamped to the rail
  const W = new Batch(), RH = rail.height;
  const toWorld = x => [mz[0] + x * Math.cos(el), mz[1] + x * Math.sin(el)];
  for (const x of [-0.35, -1.45, -L - 0.64]) {
    const [wx, wy] = toWorld(x), isTank = x < -L, top = wy - (isTank ? 0.16 : ro) - 0.012;
    for (const s of [-1, 1]) {
      const foot = [wx, RH + 0.016, s * (isTank ? 0.2 : 0.16)], head = [wx, top, s * 0.03];
      const d = [head[0] - foot[0], head[1] - foot[1], head[2] - foot[2]], len = Math.hypot(...d);
      const m = at((foot[0] + head[0]) / 2, (foot[1] + head[1]) / 2, (foot[2] + head[2]) / 2, Math.atan2(d[2], d[1]), 0, 0);
      W.add(rbox(0.035, len, 0.035, { r: 0.003, seg: 2 }), black, m);
      W.add(rbox(0.07, 0.01, 0.06, { r: 0.002, seg: 2 }), black, at(foot[0], RH + 0.021, foot[2]));
    }
    // the saddle and its U-bolt round the barrel (or the tank's cradle)
    W.add(rbox(0.07, 0.024, isTank ? 0.22 : 0.12, { r: 0.003, seg: 2 }), black, at(wx, top - 0.012, 0));
    if (!isTank) {
      const ub = []; for (let i = 0; i <= 16; i++) { const a = Math.PI * i / 16; ub.push([wx, wy + Math.sin(a) * (ro + 0.006) - 0.004, Math.cos(a) * (ro + 0.006)]); }
      ub.unshift([wx, top - 0.02, ro + 0.006]); ub.push([wx, top - 0.02, -(ro + 0.006)]);
      W.add(tube(ub, 0.004, { sides: 8, steps: 40, tension: 0.2 }), M.zinc);
      for (const s of [-1, 1]) W.add(hexPrism(0.013, 0.007), M.zinc, at(wx, top - 0.031, s * (ro + 0.006)));
    } else W.add(lathe([[R + 0.004, -0.04], [R + 0.016, -0.04, 0.002], [R + 0.016, 0.04, 0.002], [R + 0.004, 0.04]], { sides: 48, axis: 'x' }), black, at(wx, wy, 0));
  }
  // the base plate on the rail, from the tank's stand to the front A-frame, clamped each side
  {
    const x0 = toWorld(-L - 0.64)[0] - 0.15, x1 = toWorld(-0.35)[0] + 0.12;
    W.add(rbox(x1 - x0, 0.016, 0.5, { r: 0.003, seg: 2 }), black, at((x0 + x1) / 2, RH + 0.008, 0));
    for (const x of [x0 + 0.12, (x0 + x1) / 2, x1 - 0.12]) for (const s of [-1, 1]) {
      W.add(rbox(0.05, 0.012, 0.05, { r: 0.002, seg: 2 }), M.zinc, at(x, RH + 0.022, s * 0.11));
      capScrew(W, M, [x, RH + 0.028, s * 0.11], [0, 1, 0], { d: 0.01 });
    }
  }
  const barrel = new THREE.Group(); barrel.name = 'props:cannon:barrel'; barrel.position.set(...mz); barrel.rotation.z = el; group.add(barrel);
  const m1 = barrelParts.build(barrel, { name: 'cannon' }), m2 = W.build(group, { name: 'cannon-carriage' });
  const [gx, gy] = toWorld(xv + 0.02);
  const mounts = { muzzle: [...mz], gauge: [gx, gy + 0.14, 0.03], valve: [...toWorld(xv), 0], tankPlate: [...toWorld(xt + 0.05), R] };
  void extrude; void outline; void rect;
  return { group, barrel, mounts, stats: { draws: m1.length + m2.length, tris: Math.round(barrelParts.tris + W.tris) }, dispose() { group.traverse(o => o.geometry?.dispose()); group.removeFromParent(); } };
}

// a flat sticker bent round a cylinder of radius R about x (its middle at +z): y becomes the angle round
function wrapX(g, R) {
  const P = g.attributes.position, N = g.attributes.normal;
  for (let i = 0; i < P.count; i++) { const x = P.getX(i), a = P.getY(i) / R; P.setXYZ(i, x, R * Math.sin(a), R * Math.cos(a)); N.setXYZ(i, 0, Math.sin(a), Math.cos(a)); }
  return g;
}
