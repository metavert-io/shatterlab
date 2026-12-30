// Small hardware for the props, each added to a Batch at a point with an axis (the direction it points out of the face
// it sits on): hex bolts with washers, anchor bolts (a stud's threads above its nut), socket cap screws and button heads,
// hydraulic fittings with crimped ferrules, weld beads. Sizes follow the bolt's nominal diameter d by the usual
// proportions of metric hardware (a hex head 1.5 d across flats and 0.65 d high, a washer 2 d across and 0.15 d thick,
// a socket head 1.5 d across and d high: chosen, rounded from the common tables). Each is as light as it can be without
// showing it in the closest shots: turned parts take sidesFor's count (their outline within 0.6 mm of round), their
// fillets one face, edges under about half a millimetre stay sharp, and threads are a few teeth; all of it is under 4 cm
// across, so none casts a shadow (Batch), nor do weld beads (in the corner they sit in).
//   bolt(B, M, p, dir, { d, len })  anchor(B, M, p, { d })  capScrew(B, M, p, dir, { d, button, counterbore })
//   fitting(B, M, p, dir, { d, ferrule })  weldLine(B, material, [a, b], r)  hose(B, M, points, r)
//   gusset(B, material, p, dir, run, rise, t, flip)
import { lathe, hexPrism, tube, extrude, outline, at, three, sidesFor } from './geo.js';

let T = null;
const frame = (THREE, p, dir, spin = 0) => {
  T = THREE;
  const d = new T.Vector3(...dir).normalize(), q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d);
  q.multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), spin));
  return new T.Matrix4().compose(new T.Vector3(...p), q, new T.Vector3(1, 1, 1));
};
const off = (m, y) => m.clone().multiply(new T.Matrix4().makeTranslation(0, y, 0));
// (a deterministic spin for each, from where it is: no two heads turned alike)
const spinOf = p => ((Math.sin(p[0] * 12.9898 + p[1] * 78.233 + p[2] * 37.719) * 43758.5453) % 1 + 1) % 1 * Math.PI / 3;

// (a washer's underside lies on the face it sits on: its rim and top only)
const washer = (B, M, m, d) => B.add(lathe([[d, 0], [d, d * 0.15], [d * 0.55, d * 0.15]], { sides: sidesFor(d) }), M.zinc, m);

export function bolt(B, M, p, dir, { d = 0.012, len = 0.01, mat = null } = {}) {
  const THREE = three(); const m = frame(THREE, p, dir, spinOf(p));
  washer(B, M, m, d);
  B.add(hexPrism(d * 1.5, d * 0.65, { bevel: d * 0.07, corner: d * 0.06 }), mat ?? M.blackOxide, off(m, d * 0.15));
  void len;
}
// a stud set in the floor: washer, nut, the thread standing above it (a sawtooth turned round: 1.75 mm pitch for 12 mm,
// 2 mm for 16, scaled)
export function anchor(B, M, p, { d = 0.016 } = {}) {
  const THREE = three(); const m = frame(THREE, p, [0, 1, 0], spinOf(p));
  washer(B, M, m, d);
  B.add(hexPrism(d * 1.5, d * 0.8, { bevel: d * 0.07, corner: d * 0.06 }), M.zinc, off(m, d * 0.15));
  // (three teeth at twice the pitch: the same stud's height above the nut; its foot inside the nut, open)
  const pitch = d * 0.25, n = 3, r0 = d * 0.5, r1 = d * 0.42, prof = [[r1, 0]];
  for (let i = 0; i < n; i++) prof.push([r0, (i + 0.5) * pitch], [r1, (i + 1) * pitch]);
  prof.push([r1 * 0.85, n * pitch + pitch * 0.2], [0, n * pitch + pitch * 0.2]);
  B.add(lathe(prof, { sides: sidesFor(r0, 0.0008) }), M.zinc, off(m, d * 0.95));
}
// a socket head cap screw (its hex socket a dark recess), or a button head; counterbore: the head sunk into the face
export function capScrew(B, M, p, dir, { d = 0.008, button = false, counterbore = false } = {}) {
  const THREE = three(); const m = frame(THREE, p, dir, spinOf(p));
  if (button) {
    B.add(lathe([[0, 0], [d * 0.95, 0], [d * 0.9, d * 0.22, d * 0.35], [d * 0.45, d * 0.52, d * 0.2], [0, d * 0.55]], { sides: sidesFor(d * 0.95), seg: 1 }), M.blackOxide, m);
    B.add(hexPrism(d * 0.5, d * 0.02, { seg: 0 }), M.rubber, off(m, d * 0.545));
    return;
  }
  const h = d, y0 = counterbore ? -h * 0.85 : 0;
  if (counterbore) B.add(lathe([[d * 0.86, -0.0001], [d * 0.86, -h * 0.9], [0, -h * 0.9]], { sides: sidesFor(d * 0.86) }), M.rubber, m);
  B.add(lathe([[0, 0], [d * 0.75, 0], [d * 0.75, h, d * 0.08], [d * 0.45, h], [0, h]], { sides: sidesFor(d * 0.75), seg: 1 }), M.blackOxide, off(m, y0));
  B.add(hexPrism(d * 0.5, d * 0.03, { seg: 0 }), M.rubber, off(m, y0 + h - d * 0.01));
}
// a hydraulic fitting: a hex body on the port and a nut, gold zinc; ferrule: the hose's crimped sleeve (six crimp
// flats show as ridges round it)
export function fitting(B, M, p, dir, { d = 0.016, ferrule = false } = {}) {
  const THREE = three(); const m = frame(THREE, p, dir, spinOf(p));
  B.add(hexPrism(d * 1.35, d * 0.55, { bevel: d * 0.05, corner: d * 0.05 }), M.yellowZinc, m);
  B.add(lathe([[d * 0.4, d * 0.55], [d * 0.45, d * 0.55], [d * 0.45, d * 0.8], [d * 0.35, d * 0.8]], { sides: sidesFor(d * 0.45) }), M.yellowZinc, m);
  B.add(hexPrism(d * 1.2, d * 0.5, { bevel: d * 0.05, corner: d * 0.05 }), M.yellowZinc, off(m, d * 0.8));
  if (ferrule) {
    const prof = [[d * 0.45, 0], [d * 0.62, 0, d * 0.05]];
    for (let i = 0; i < 3; i++) prof.push([d * 0.62, d * (0.3 + i * 0.5)], [d * 0.58, d * (0.5 + i * 0.5), d * 0.04], [d * 0.62, d * (0.7 + i * 0.5)]);
    prof.push([d * 0.62, d * 1.9, d * 0.05], [d * 0.5, d * 1.95]);
    B.add(lathe(prof, { sides: sidesFor(d * 0.62), seg: 1 }), M.zinc, off(m, d * 1.3));
  }
}
// a weld bead along a straight seam (a tube half sunk in the corner)
export function weldLine(B, mat, [a, b], r) {
  B.add(tube([a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], b], r, { sides: 6, steps: 2 }), mat, null, { cast: false });
}

// a hydraulic hose with a crimped fitting at each end (a ferrule's crimp ridges and a hex)
export function hose(B, M, pts, r) {
  B.add(tube(pts, r, { sides: 10, steps: 40 }), M.hose);
  for (const [p, q] of [[pts[0], pts[1]], [pts[pts.length - 1], pts[pts.length - 2]]]) fitting(B, M, p, [q[0] - p[0], q[1] - p[1], q[2] - p[2]], { d: r * 2, ferrule: true });
}

// a triangular gusset plate standing on a face: its right angle at p, one leg along dir (in the face) for `run`, the
// other `rise` up the wall it braces; thickness t across; flip: hanging under a ceiling (a knee under the crown)
export function gusset(B, paint, p, dir, run, rise, t, flip = false) {
  const g = extrude(outline([[0, 0], [run, 0], [0, rise]], [0.003, 0.005, 0.005], { seg: 2 }), t, { bevel: 0.0012, seg: 2 });
  g.translate(0, 0, -t / 2);
  const yaw = Math.atan2(-dir[2], dir[0]), m = at(p[0], p[1], p[2], 0, yaw, 0);
  if (flip) m.multiply(at(0, 0, 0, Math.PI, 0, 0));
  B.add(g, paint, m);
}
