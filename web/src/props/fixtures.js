// The shoot's light fixtures, as bodies in shot (stage/fixtures.js's placement API, so set.js swaps the bodies only):
//   a fresnel: a spun drum with its vent rings and a louvred top, the lens in a retaining ring (its face emissive, as the
//     stand-ins': the probes and the bloom see it), the accessory clips, a barn door ring with four hinged leaves, the
//     yoke round the drum's middle (its tilt knobs, the spigot's receiver), focus knob underneath, a status LED on its
//     side;
//   an LED panel: a bevelled housing, the diffuser recessed in its bezel (emissive, its emitters a faint grid), a heat
//     sink's fins and a control box with its display and knobs on the back, four hinged leaves, the yoke and its knobs,
//     the power cable down to the floor;
//   on a stand: a C-stand (three legs in stepped collars, three chrome riser sections with their knuckles, a baby pin),
//     a sandbag over its lowest leg; or hung: a drop pipe up to `hang` with a half coupler round the rigging's tube and
//     a safety cable.
// Sizes are chosen from common studio fixtures (none is a real model). The heads aim as the stand-ins' did (the face's
// middle at the light, looking at its target); the yoke turns with the head's heading only, and the head tilts in it
// about its own middle. Every fixture takes the props' materials of the line's probe blend (the stands' and the
// cannon's), so set.js's merge folds them into the draws those already make.
//
//   const fx = createFixtures(THREE, { mat, maps, probes })
//   fx.fresnel(light, { size, faceGlow, tint, doors, stand | hang })            -> Group
//   fx.panel(light | { position, target }, { w, h, depth, faceGlow, tint, cols, rows, doors, stand | hang })   -> Group
// (light: a SpotLight/RectAreaLight or { position, target: { position } }; mat: the page's registry for the faces'
// materials, so they are warmed with the rest)
import { vec3, float, uv, abs, fract, smoothstep, length, max } from 'three/tsl';
import { use, Batch, rbox, extrude, outline, rect, circle, lathe, tube, at, along } from './geo.js';
import { propMaterials } from './mats.js';
import { capScrew } from './hardware.js';

export function createFixtures(THREE, { mat = m => m, maps = {}, probes = null } = {}) {
  use(THREE);
  const glow = new Map();
  // a fresnel's lens: concentric steps catching the lamp, brightest at the middle (as the stand-ins')
  const lensMat = (g, tint) => {
    const k = `lens|${g}|${tint}`; if (glow.has(k)) return glow.get(k);
    const m = mat(new THREE.MeshBasicNodeMaterial({ fog: false })); m.name = 'fixture-lens';
    const r = length(uv().sub(0.5)).mul(2), ring = smoothstep(0.0, 0.18, abs(fract(r.mul(7)).sub(0.5)));
    m.colorNode = vec3(...tint).mul(float(g)).mul(smoothstep(1.0, 0.0, r).mul(0.6).add(0.4)).mul(ring.mul(0.35).add(0.65));
    glow.set(k, m); return m;
  };
  // an LED panel's diffuser: even, its emitters faintly a grid, its edge a little darker (as the stand-ins')
  const diffMat = (g, tint, cols, rows) => {
    const k = `diff|${g}|${tint}|${cols}|${rows}`; if (glow.has(k)) return glow.get(k);
    const m = mat(new THREE.MeshBasicNodeMaterial({ fog: false })); m.name = 'fixture-diffuser';
    const q = uv(), d = max(abs(fract(q.x.mul(cols)).sub(0.5)), abs(fract(q.y.mul(rows)).sub(0.5)));
    const edge = smoothstep(0.0, 0.04, q.x).mul(smoothstep(1.0, 0.96, q.x)).mul(smoothstep(0.0, 0.04, q.y)).mul(smoothstep(1.0, 0.96, q.y));
    m.colorNode = vec3(...tint).mul(float(g)).mul(smoothstep(0.5, 0.3, d).mul(0.12).add(0.88)).mul(edge.mul(0.25).add(0.75));
    glow.set(k, m); return m;
  };
  // the control box's display: a dim readout (chosen)
  const screen = mat(new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(0.05, 0.16, 0.13), fog: false })); screen.name = 'fixture-display';
  // a fresnel's status LED: dim green (chosen)
  const status = mat(new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(0.03, 0.2, 0.025), fog: false })); status.name = 'fixture-status';

  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const posOf = l => l.position, aimOf = l => l.target?.position ?? l.target ?? null;
  // a frame at p with +z toward t (as Object3D.lookAt turns a non-camera), or the light's own turn
  const headFrame = (p, t, q) => {
    const m = new THREE.Matrix4();
    if (t) { const d = V(t.x - p.x, t.y - p.y, t.z - p.z); if (Math.abs(d.clone().normalize().y) > 0.999) t = V(t.x + 1e-3, t.y, t.z); m.lookAt(t, p, V(0, 1, 0)); }
    else m.makeRotationFromQuaternion(q);
    return m.setPosition(p);
  };
  const mul = (A, ...B) => B.reduce((a, b) => a.multiply(b), A.clone());
  const rod = (B, m, a, b, r, sides = 14) => B.add(lathe([[r, 0], [r, 1]], { sides }), m, along(a, b));
  const leafOutline = (w0, w1, h) => [[-w0 / 2, 0], [w0 / 2, 0], [w1 / 2, h], [-w1 / 2, h]];

  // ---- the barn doors: four leaves hinged round a face (half sizes hx, hy), opened by `doors` as the stand-ins' were
  function barnDoors(B, M, H, { hx, hy, z, doors, big, small, depth }) {
    for (let k = 0; k < 4; k++) {
      const horiz = k % 2 === 0, half = horiz ? hy : hx, len = 2 * (horiz ? hx : hy), L = horiz ? big : small;
      const open = (Math.PI / 2 - doors) * (horiz ? 1 : 0.9);
      const P = mul(H, at(0, 0, z, 0, 0, k * Math.PI / 2), at(0, half, 0, open, 0, 0));
      // the leaf (rolled edge along its free end), its hinge's barrel and two knuckles
      B.add(extrude(outline(leafOutline(len, len * (horiz ? 1.12 : 0.7), L), 0.006, { seg: 2 }), 0.0018, { bevel: 0.0006, seg: 1 }), M.anodised, mul(P, at(0, 0, -0.0009)));
      B.add(lathe([[0.0035, 0], [0.0035, 1]], { sides: 10, axis: 'x' }), M.anodised, mul(P, at(-len * (horiz ? 0.56 : 0.35), L, 0), new THREE.Matrix4().makeScale(len * (horiz ? 1.12 : 0.7), 1, 1)));
      for (const s of [-1, 1]) B.add(lathe([[0.005, 0], [0.005, 0.03]], { sides: 12, axis: 'x' }), M.blackOxide, mul(P, at(s * len * 0.3 - 0.015, 0, 0)));
    }
    void depth;
  }

  // ---- a C-stand from the floor to a spigot at `top` (x, y, z), turned by yaw; a sandbag over its lowest leg
  function cStand(B, M, top, yaw = 0) {
    const [x, y, z] = top, y0 = 0.05, run = y - y0;
    // the riser: three chrome sections, each running 12 cm inside the one below, a knuckle (collar and T-knob) at each top
    const r = [0.0165, 0.0135, 0.011], tops = [y0 + run * 0.42, y0 + run * 0.74, y - 0.07];
    let from = y0;
    for (let i = 0; i < 3; i++) {
      rod(B, M.chrome, [x, from, z], [x, tops[i], z], r[i], 16);
      if (i < 2) {
        B.add(lathe([[r[i] + 0.006, 0], [r[i] + 0.006, 0.045, 0.003], [r[i + 1] + 0.002, 0.05]], { sides: 16 }), M.blackOxide, at(x, tops[i] - 0.045, z));
        const a = yaw + 0.6 + i * 1.9;
        B.add(lathe([[0.004, 0], [0.004, 0.03]], { sides: 8, axis: 'x' }), M.zinc, mul(at(x, tops[i] - 0.022, z, 0, a, 0), at(r[i] + 0.006, 0, 0)));
        B.add(lathe([[0, 0], [0.012, 0, 0.003], [0.012, 0.012, 0.004], [0, 0.014]], { sides: 12, axis: 'x' }), M.knob, mul(at(x, tops[i] - 0.022, z, 0, a, 0), at(r[i] + 0.036, 0, 0)));
      }
      from = tops[i] - 0.12;
    }
    // the baby pin and its collar at the top
    B.add(lathe([[0.012, 0], [0.012, 0.02, 0.002], [0.008, 0.022], [0.008, 0.07, 0.002], [0, 0.072]], { sides: 16 }), M.zinc, at(x, y - 0.07, z));
    // the base: three legs, each from its own collar (stepped up the riser so they fold past each other) to a rubber foot
    const hs = [0.085, 0.16, 0.235], reach = [0.44, 0.42, 0.4];
    for (let k = 0; k < 3; k++) {
      const a = yaw + k * 2 * Math.PI / 3, c = Math.cos(a), s = Math.sin(a);
      B.add(lathe([[0.024, 0], [0.024, 0.04, 0.003], [0.019, 0.042]], { sides: 16 }), M.chrome, at(x, hs[k] - 0.02, z));
      const a0 = [x + c * 0.026, hs[k], z + s * 0.026], f = [x + c * reach[k], 0.018, z + s * reach[k]];
      rod(B, M.chrome, a0, f, 0.0105, 12);
      B.add(lathe([[0.016, 0], [0.016, 0.02, 0.004], [0, 0.022]], { sides: 12 }), M.rubber, at(f[0], 0, f[2]));
      if (k === 0) {
        // the sandbag: two pouches either side of the leg, joined by its strap over it (canvas, chosen black)
        const t = 0.72, p = [a0[0] + (f[0] - a0[0]) * t, a0[1] + (f[1] - a0[1]) * t, a0[2] + (f[2] - a0[2]) * t];
        for (const side of [-1, 1]) {
          const px = p[0] - s * side * 0.075, pz = p[2] + c * side * 0.075;
          const g = new THREE.SphereGeometry(1, 20, 12); g.scale(0.07, 0.045, 0.13);
          B.add(g, M.canvas(0x232322), at(px, 0.045, pz, 0, Math.PI / 2 - a, 0));   // (their length along the leg)
        }
        B.add(rbox(0.17, 0.012, 0.06, { r: 0.005, seg: 2 }), M.canvas(0x232322), at(p[0], p[1] + 0.015, p[2], 0, -Math.PI / 2 - a, 0));   // (across the leg)
      }
    }
  }

  // ---- a drop pipe from `bottom` up to the rigging at `hang`, a half coupler round the rigging's tube, a safety cable
  function dropPipe(B, M, bottom, hang, yaw = 0) {
    const [x, y, z] = bottom;
    rod(B, M.zinc, [x, y, z], [x, hang - 0.05, z], 0.0241, 16);
    // the coupler: a forged clamp half round the (rigging's) tube above, its T-bolt
    B.add(rbox(0.07, 0.06, 0.09, { r: 0.008, seg: 2 }), M.blackOxide, at(x, hang - 0.03, z, 0, yaw, 0));
    capScrew(B, M, [x + Math.cos(yaw) * 0.035, hang - 0.03, z - Math.sin(yaw) * 0.035], [Math.cos(yaw), 0, -Math.sin(yaw)], { d: 0.008 });
    // the safety cable: a loop from the yoke's top round the rigging (a thin wire rope)
    B.add(tube([[x + 0.03, y + 0.02, z], [x + 0.06, (y + hang) / 2, z + 0.02], [x + 0.035, hang + 0.03, z], [x - 0.035, hang + 0.03, z], [x - 0.05, (y + hang) / 2, z - 0.02], [x - 0.03, y + 0.02, z]], 0.0022, { sides: 6, steps: 40 }), M.zinc);
  }

  // ---- the yoke: a U of flat bar from the receiver round the head's sides to its tilt pivot (C: the head's middle)
  function yoke(B, M, C, yaw, halfW, arm, up) {
    const Y = mul(new THREE.Matrix4().makeTranslation(C.x, C.y, C.z), at(0, 0, 0, 0, yaw, 0));
    const s = up ? 1 : -1;
    for (const side of [-1, 1]) {
      B.add(rbox(0.012, arm, 0.045, { r: 0.004, seg: 2 }), M.anodised, mul(Y, at(side * (halfW + 0.026), s * arm / 2, 0)));
      // the pivot: a friction disc on the head, the tilt knob outside (black: red ones either side of a hung head read as
      // a pair of eyes in the wide shots)
      B.add(lathe([[0.028, 0], [0.028, 0.02, 0.003], [0, 0.02]], { sides: 20, axis: 'x' }), M.blackOxide, mul(Y, at(side > 0 ? halfW : -halfW - 0.02, 0, 0)));
      B.add(lathe([[0.012, 0], [0.032, 0.004, 0.004], [0.032, 0.024, 0.008], [0.014, 0.03], [0, 0.03]], { sides: 18, axis: 'x' }), M.rubber, mul(Y, at(side * (halfW + 0.032), 0, 0, 0, side > 0 ? 0 : Math.PI, 0)));
    }
    B.add(rbox(2 * halfW + 0.064, 0.014, 0.045, { r: 0.004, seg: 2 }), M.anodised, mul(Y, at(0, s * arm, 0)));
    // the receiver for the stand's pin (or the pipe's), its lock knob
    B.add(lathe([[0.016, 0], [0.016, 0.06, 0.003], [0, 0.06]], { sides: 16 }), M.anodised, mul(Y, at(0, s * arm + (up ? 0 : -0.06), 0)));
    B.add(lathe([[0, 0], [0.012, 0, 0.003], [0.012, 0.012, 0.004], [0, 0.014]], { sides: 12, axis: 'x' }), M.rubber, mul(Y, at(0.016, s * (arm + 0.03), 0)));
    return new THREE.Vector3(0, s * (arm + 0.06), 0).applyMatrix4(Y);
  }

  const finish = (B, g, name) => { B.build(g, { name }); return g; };
  const yawOf = H => { const z = V(0, 0, 1).transformDirection(H); return Math.atan2(z.x, z.z); };

  // a fresnel: the drum along -z of its head frame (the face at z = 0, looking down +z)
  function fresnel(light, { size = 0.4, faceGlow = 24, tint = [1.0, 0.86, 0.68], doors = 0.7, stand = false, hang = 0 } = {}) {
    const g = new THREE.Group(); g.name = 'props:fixture:fresnel';
    const p = posOf(light).clone(), t = aimOf(light), H = headFrame(p, t ? t.clone() : null, light.quaternion);
    const M = propMaterials(THREE, { maps, probes }), B = new Batch();
    const r = size / 2, L = size * 0.9;
    // the drum: a spun shell from the lens's lip back to a domed rear, vent rings over its back half
    B.add(lathe([[r * 0.9, 0.006], [r, 0.006, 0.003], [r, -0.03, 0.002], [r * 0.97, -0.036], [r * 0.97, -L * 0.86, 0.008], [r * 0.82, -L, 0.03], [0, -L - 0.006]], { sides: 48, axis: 'z' }), M.anodised, H);
    for (let k = 0; k < 4; k++) B.add(lathe([[r * 0.965, 0], [r * 1.035, 0, 0.002], [r * 1.035, 0.009, 0.002], [r * 0.965, 0.009]], { sides: 48, axis: 'z' }), M.anodised, mul(H, at(0, 0, -L * (0.42 + k * 0.12))));
    // the louvred top: a raised cowl with slats across it
    B.add(rbox(r * 1.0, 0.03, L * 0.42, { r: 0.006, seg: 2 }), M.anodised, mul(H, at(0, r * 0.95 + 0.012, -L * 0.62)));
    for (let k = 0; k < 6; k++) B.add(rbox(r * 1.06, 0.004, 0.014, { r: 0.0015, seg: 1 }), M.anodised, mul(H, at(0, r * 0.95 + 0.03, -L * (0.45 + k * 0.068), 0.4, 0, 0)));
    // the lens's retaining ring and the accessory clips top and bottom
    B.add(new THREE.TorusGeometry(r * 0.885, 0.006, 8, 48), M.blackOxide, mul(H, at(0, 0, 0.004)));
    for (const s of [-1, 1]) B.add(rbox(0.06, 0.016, 0.04, { r: 0.004, seg: 2 }), M.anodised, mul(H, at(0, s * (r + 0.006), 0.012)));
    // the focus knob under the rear (black), and one status LED on the drum's side ahead of the yoke, dim green in a small
    // bezel, looking across the beam rather than along it (from behind, as the opening shot sees a hung head, or from the
    // front, it is edge-on; its brightness chosen: lit, not glowing)
    B.add(lathe([[0.008, 0], [0.008, 0.03], [0.02, 0.032, 0.004], [0.02, 0.05, 0.006], [0, 0.052]], { sides: 16 }), M.rubber, mul(H, at(0, -r * 0.95, -L * 0.82, Math.PI, 0, 0)));
    {
      const lx = r * 0.97 - 0.001, ly = r * 0.3, lz = -L * 0.26;
      B.add(lathe([[0, 0], [0.005, 0, 0.001], [0.005, 0.0025, 0.0008], [0, 0.0025]], { sides: 12, axis: 'x' }), M.rubber, mul(H, at(lx, ly, lz)));
      B.add(new THREE.CircleGeometry(0.0025, 12), status, mul(H, at(lx + 0.0027, ly, lz, 0, Math.PI / 2, 0)));
    }
    // the barn door ring (a plate round the face) and its four leaves
    const d = size * 1.02;
    B.add(extrude(outline(rect(d + 0.04, d + 0.04), 0.01, { seg: 2 }), 0.012, { bevel: 0.002, seg: 1, holes: [circle(r * 0.95, 40)] }), M.anodised, mul(H, at(0, 0, 0.014)));
    barnDoors(B, M, H, { hx: d / 2, hy: d / 2, z: 0.03, doors, big: size * 0.55, small: size * 0.55 * 0.7 });
    // the yoke round the drum's middle, its heading the head's; the stand or the pipe at its foot (or top)
    const C = V(0, 0, -L * 0.45).applyMatrix4(H), yaw = yawOf(H);
    const end = yoke(B, M, C, yaw, r + 0.006, r * 1.45, !!hang);
    if (hang) dropPipe(B, M, [end.x, end.y, end.z], hang, yaw);
    else if (stand) cStand(B, M, [end.x, end.y, end.z], yaw + 0.5);
    finish(B, g, 'fixture-fresnel');
    // the lens: its own mesh (no shadow: it is the light's face)
    const face = new THREE.Mesh(new THREE.CircleGeometry(r * 0.86, 48), lensMat(faceGlow, tint));
    face.matrixAutoUpdate = false; face.matrix.copy(mul(H, at(0, 0, 0.002))); g.add(face);
    return g;
  }

  // an LED panel: its housing behind the diffuser (the face at z = 0 of its head frame, looking down +z)
  function panel(light, { w = 0.6, h = 0.3, faceGlow = 8, tint = [1.0, 0.98, 0.95], cols = 16, rows = 8, doors = 0.9, stand = false, hang = 0, depth = 0.07 } = {}) {
    const g = new THREE.Group(); g.name = 'props:fixture:panel';
    const p = posOf(light).clone(), t = aimOf(light), H = headFrame(p, t ? t.clone() : null, light.quaternion);
    const M = propMaterials(THREE, { maps, probes }), B = new Batch();
    const W = w + 0.04, Hh = h + 0.04;
    // the housing and its bezel round the recessed diffuser
    B.add(rbox(W, Hh, depth, { r: 0.012, seg: 2 }), M.anodised, mul(H, at(0, 0, -depth / 2 - 0.004)));
    B.add(extrude(outline(rect(W, Hh), 0.012, { seg: 2 }), 0.009, { bevel: 0.0025, seg: 2, holes: [outline(rect(w, h), 0.003, { seg: 1 })] }), M.anodised, mul(H, at(0, 0, -0.005)));
    // the heat sink's fins over the back's upper part, the control box below them (a display, two knobs)
    const back = -depth - 0.004, nf = Math.max(6, Math.round(w / 0.022));
    for (let i = 0; i < nf; i++) B.add(rbox(0.0022, h * 0.5, 0.02, { r: 0.0008, seg: 1 }), M.anodised, mul(H, at(-w * 0.45 + (i + 0.5) * w * 0.9 / nf, h * 0.2, back - 0.01)));
    B.add(rbox(Math.min(0.16, w * 0.4), h * 0.3, 0.034, { r: 0.006, seg: 2 }), M.anodised, mul(H, at(w * 0.18, -h * 0.26, back - 0.017)));
    B.add(new THREE.PlaneGeometry(0.06, 0.028), screen, mul(H, at(w * 0.18 - 0.025, -h * 0.26, back - 0.0345, 0, Math.PI, 0)));
    for (const k of [0, 1]) B.add(lathe([[0, 0], [0.011, 0, 0.002], [0.011, 0.014, 0.004], [0, 0.016]], { sides: 14, axis: 'z' }), M.knob, mul(H, at(w * 0.18 + 0.03 + k * 0.03, -h * 0.26, back - 0.034, Math.PI, 0, 0)));
    // the leaves
    barnDoors(B, M, H, { hx: W / 2, hy: Hh / 2, z: 0.005, doors, big: Math.min(w, h) * 0.35, small: Math.min(w, h) * 0.35 });
    // the yoke round the housing's sides at its middle depth; the stand or the pipe
    const C = V(0, 0, -depth / 2 - 0.004).applyMatrix4(H), yaw = yawOf(H);
    const end = yoke(B, M, C, yaw, W / 2 + 0.004, Math.max(h, depth) / 2 + 0.07, !!hang);
    if (hang) dropPipe(B, M, [end.x, end.y, end.z], hang, yaw);
    else if (stand) {
      cStand(B, M, [end.x, end.y, end.z], yaw + 0.5);
      // the power cable from the control box down beside the riser to the floor and away
      const cb = V(w * 0.18 + 0.05, -h * 0.26 - 0.03, back - 0.03).applyMatrix4(H);
      const out = [end.x - Math.sin(yaw) * 0.6, 0.006, end.z - Math.cos(yaw) * 0.6];
      B.add(tube([[cb.x, cb.y, cb.z], [cb.x, cb.y - 0.25, cb.z], [end.x + 0.04, end.y * 0.5, end.z + 0.03], [end.x + 0.05, 0.1, end.z + 0.04], [end.x + 0.1, 0.007, end.z + 0.08], out], 0.0045, { sides: 8, steps: 64 }), M.cable);
    }
    finish(B, g, 'fixture-panel');
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), diffMat(faceGlow, tint, cols, rows));
    face.matrixAutoUpdate = false; face.matrix.copy(mul(H, at(0, 0, 0.001))); g.add(face);
    return g;
  }

  return { fresnel, panel };
}
