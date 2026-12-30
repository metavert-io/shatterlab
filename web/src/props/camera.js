// The high-speed camera on its tripod (set.js's camera on the camera side: the body's middle at `at`, the lens toward
// `aim`): a cine tripod (two-stage legs with their locks, the spider casting, rubber feet and a ground spreader, a
// 100 mm bowl), a fluid head with its pan bar, the quick-release plate, and the camera: a finned body with its top handle,
// rear connectors, a status display and the tally light, on a lens mount with a cine prime (focus and iris rings geared,
// the front element coated glass) under a short hood. A cable from its back down a leg to the floor. Invented: no maker
// or model is real; sizes are chosen from common high-speed cameras and tripods.
//
//   const c = create(THREE, { at, aim, maps, probes })  -> { group, mounts: { lens, display }, dispose(), stats }
// mounts: lens: the front element's middle; display: the rear display's middle (where STAGE may glow or frame)
import { use, Batch, rbox, extrude, outline, lathe, tube, at as place, along } from './geo.js';
import { propMaterials } from './mats.js';
import { capScrew } from './hardware.js';

export function create(THREE, { at, aim, maps = {}, probes = null } = {}) {
  use(THREE);
  const P = new THREE.Vector3(...at), A = new THREE.Vector3(...aim);
  // (the line's probe blend: the stands' and the cannon's materials, so the set's merge folds these into their draws)
  const M = propMaterials(THREE, { maps, probes }), B = new Batch();
  const group = new THREE.Group(); group.name = 'props:camera';
  const mul = (X, ...Y) => Y.reduce((a, b) => a.multiply(b), X.clone());
  const rod = (m, a, b, r, sides = 14) => B.add(lathe([[r, 0], [r, 1]], { sides }), m, along(a, b));
  const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

  // ---- the tripod: the spider under the bowl, three two-stage legs to rubber feet, a ground spreader between them
  // (the bowl's rim yS: the head, the plate and the body stack up from it to put the body's middle at `at`)
  const yS = P.y - 0.259, feet = [];
  B.add(lathe([[0.05, 0], [0.062, 0.006, 0.004], [0.062, 0.034, 0.004], [0.05, 0.04], [0, 0.04]], { sides: 24 }), M.anodised, place(P.x, yS - 0.04, P.z));
  for (let k = 0; k < 3; k++) {
    const a = k * 2.094 + 0.5, c = Math.cos(a), s = Math.sin(a);
    const top = [P.x + c * 0.065, yS - 0.02, P.z + s * 0.065], foot = [P.x + c * 0.45, 0.025, P.z + s * 0.45];
    feet.push(foot);
    // the hinge lug, the upper stage (twin tubes), its lock, the lower stage
    B.add(rbox(0.03, 0.05, 0.04, { r: 0.006, seg: 2 }), M.anodised, place(top[0], top[1] - 0.01, top[2], 0, -a, 0));
    const knee = lerp(top, foot, 0.52), side = [-s * 0.012, 0, c * 0.012];
    for (const sg of [-1, 1]) rod(M.anodised, [top[0] + side[0] * sg, top[1], top[2] + side[2] * sg], [knee[0] + side[0] * sg, knee[1], knee[2] + side[2] * sg], 0.0095, 12);
    B.add(rbox(0.05, 0.06, 0.03, { r: 0.008, seg: 2 }), M.blackOxide, mul(along(knee, foot), new THREE.Matrix4().makeScale(1, 1 / Math.hypot(foot[0] - knee[0], foot[1] - knee[1], foot[2] - knee[2]), 1), place(0, 0.01, 0, 0, Math.PI / 2 - a, 0)));
    for (const sg of [-1, 1]) rod(M.aluminium, [knee[0] + side[0] * sg * 0.8, knee[1], knee[2] + side[2] * sg * 0.8], [foot[0], foot[1] + 0.02, foot[2]], 0.0075, 12);
    B.add(lathe([[0.017, 0], [0.017, 0.028, 0.006], [0.01, 0.04], [0, 0.04]], { sides: 14 }), M.rubber, place(foot[0], 0, foot[2]));
  }
  // the ground spreader: a hub and three arms to the feet's clips
  B.add(lathe([[0.03, 0], [0.03, 0.018, 0.004], [0, 0.018]], { sides: 16 }), M.anodised, place(P.x, 0.01, P.z));
  for (const f of feet) {
    const d = [f[0] - P.x, 0, f[2] - P.z], L = Math.hypot(d[0], d[2]), a = Math.atan2(d[2], d[0]);
    B.add(rbox(L - 0.05, 0.008, 0.022, { r: 0.003, seg: 1 }), M.anodised, place(P.x + d[0] / 2, 0.018, P.z + d[2] / 2, 0, -a, 0));
    B.add(rbox(0.04, 0.02, 0.04, { r: 0.005, seg: 2 }), M.blackOxide, place(f[0] - d[0] / L * 0.03, 0.02, f[2] - d[2] / L * 0.03, 0, -a, 0));
  }

  // ---- the bowl and the fluid head, its pan bar back and down to a rubber grip
  B.add(lathe([[0.05, 0], [0.056, 0.02, 0.006], [0.045, 0.034], [0, 0.034]], { sides: 24 }), M.anodised, place(P.x, yS, P.z));
  const yaw = Math.atan2(A.x - P.x, A.z - P.z), pitch = Math.atan2(A.y - P.y, Math.hypot(A.x - P.x, A.z - P.z));
  const Hd = mul(new THREE.Matrix4().makeTranslation(P.x, yS + 0.034, P.z), place(0, 0, 0, 0, yaw, 0));
  B.add(lathe([[0.048, 0], [0.048, 0.05, 0.006], [0.04, 0.056], [0, 0.056]], { sides: 24 }), M.anodised, Hd);   // the pan base
  B.add(rbox(0.11, 0.07, 0.11, { r: 0.012, seg: 2 }), M.anodised, mul(Hd, place(0, 0.09, 0)));                 // the tilt body
  for (const s of [-1, 1]) B.add(lathe([[0, 0], [0.018, 0, 0.004], [0.018, 0.016, 0.006], [0, 0.018]], { sides: 16, axis: 'x' }), M.knob, mul(Hd, place(s * 0.055, 0.09, 0, 0, s > 0 ? 0 : Math.PI, 0)));
  {
    const a = [0.035, 0.1, -0.06], b = [0.06, -0.06, -0.48];
    const pa = new THREE.Vector3(...a).applyMatrix4(Hd), pb = new THREE.Vector3(...b).applyMatrix4(Hd), pg = pa.clone().lerp(pb, 0.62);
    rod(M.anodised, pa.toArray(), pb.toArray(), 0.011, 14);
    rod(M.rubber, pg.toArray(), pb.toArray(), 0.0145, 14);
  }
  // ---- the camera: its frame on the head, tilted to the aim
  const C = mul(Hd, place(0, 0.125 + 0.02 + 0.08, 0), place(0, 0, 0, -pitch, 0, 0));
  B.add(rbox(0.1, 0.014, 0.18, { r: 0.003, seg: 2 }), M.blackOxide, mul(C, place(0, -0.087, -0.01)));            // the QR plate
  // the body: 0.17 wide, 0.16 tall, 0.25 long (its middle at the frame's origin), fins down each side, the top handle
  B.add(rbox(0.17, 0.16, 0.25, { r: 0.01, seg: 2 }), M.anodised, mul(C, place(0, 0, -0.02)));
  for (const s of [-1, 1]) for (let i = 0; i < 9; i++) B.add(rbox(0.008, 0.12, 0.006, { r: 0.002, seg: 1 }), M.anodised, mul(C, place(s * 0.088, 0, -0.12 + i * 0.022)));
  for (const z of [-0.1, 0.06]) B.add(rbox(0.024, 0.04, 0.024, { r: 0.004, seg: 2 }), M.anodised, mul(C, place(0, 0.1, z)));
  B.add(rbox(0.03, 0.026, 0.22, { r: 0.01, seg: 2 }), M.rubber, mul(C, place(0, 0.132, -0.02)));
  // the back: a status display, three BNC jacks, a power socket, the tally light
  const display = new THREE.Vector3(0.03, 0.035, -0.146).applyMatrix4(C);
  B.add(rbox(0.07, 0.04, 0.004, { r: 0.003, seg: 1 }), M.blackOxide, mul(C, place(0.03, 0.035, -0.146)));
  const screenMat = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(0.06, 0.2, 0.24), fog: false }); screenMat.name = 'camera-display'; M.list.push(screenMat);
  B.add(new THREE.PlaneGeometry(0.06, 0.03), screenMat, mul(C, place(0.03, 0.035, -0.1485, 0, Math.PI, 0)));
  for (let i = 0; i < 3; i++) {
    B.add(lathe([[0.0065, 0], [0.0065, 0.012, 0.001], [0.0045, 0.013], [0.0045, 0.02], [0, 0.02]], { sides: 12, axis: 'z' }), M.zinc, mul(C, place(-0.055 + i * 0.024, -0.04, -0.145, Math.PI, 0, 0)));
  }
  B.add(lathe([[0.011, 0], [0.011, 0.016, 0.002], [0, 0.016]], { sides: 16, axis: 'z' }), M.blackOxide, mul(C, place(0.05, -0.045, -0.145, Math.PI, 0, 0)));
  const tallyMat = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(4, 0.2, 0.1), fog: false }); tallyMat.name = 'camera-tally'; M.list.push(tallyMat);
  B.add(new THREE.SphereGeometry(0.0055, 10, 8), tallyMat, mul(C, place(0.07, 0.065, 0.1)));
  // the lens mount and the lens: a cine prime with geared focus and iris rings, the front element, a short hood
  B.add(lathe([[0.06, 0], [0.06, 0.012, 0.002], [0.05, 0.016], [0.05, 0.022], [0, 0.022]], { sides: 32, axis: 'z' }), M.blackOxide, mul(C, place(0, 0, 0.105)));
  B.add(lathe([[0.048, 0], [0.048, 0.2, 0.003], [0, 0.2]], { sides: 36, axis: 'z' }), M.anodised, mul(C, place(0, 0, 0.125)));
  const gear = (R, teeth, depth) => { const pts = []; for (let i = 0; i < teeth * 2; i++) { const a = Math.PI * i / teeth, r = i % 2 ? R : R + depth; pts.push([r * Math.cos(a), r * Math.sin(a)]); } return outline(pts, 0.0004, { seg: 1 }); };
  B.add(extrude(gear(0.053, 60, 0.0025), 0.03, { bevel: 0.0008, seg: 1 }), M.anodised, mul(C, place(0, 0, 0.16)));       // focus
  B.add(extrude(gear(0.051, 56, 0.0022), 0.016, { bevel: 0.0008, seg: 1 }), M.anodised, mul(C, place(0, 0, 0.255)));     // iris
  B.add(lathe([[0.049, 0], [0.058, 0.05, 0.003], [0.055, 0.05], [0.046, 0.003]], { sides: 36, axis: 'z' }), M.anodised, mul(C, place(0, 0, 0.32)));  // the hood
  B.add(new THREE.CircleGeometry(0.043, 36), M.lensGlass, mul(C, place(0, 0, 0.323)));
  const lens = new THREE.Vector3(0, 0, 0.323).applyMatrix4(C);
  // the cable: from the back's socket down beside a leg to the floor and away behind
  {
    const sock = new THREE.Vector3(0.05, -0.045, -0.165).applyMatrix4(C), f = feet[1];
    B.add(tube([sock.toArray(), [sock.x, sock.y - 0.12, sock.z - 0.03], lerp([P.x, yS, P.z], f, 0.45), lerp([P.x, yS, P.z], f, 0.85), [f[0] + 0.05, 0.007, f[2] + 0.04], [f[0] + 0.35, 0.006, f[2] + 0.2]], 0.0042, { sides: 8, steps: 72 }), M.cable);
    capScrew(B, M, [P.x, yS + 0.02, P.z + 0.06], [0, 0, 1], { d: 0.006 });
  }
  const statics = B.build(group, { name: 'camera' });
  return {
    group, mounts: { lens: lens.toArray(), display: display.toArray() },
    stats: { draws: statics.length, tris: Math.round(B.tris) },
    dispose() { group.traverse(o => o.geometry?.dispose()); group.removeFromParent(); },
  };
}
