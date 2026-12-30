// The bottle's burst-test rig: a four-pillar frame on a welded steel table, the bottle hanging by its finish from a sealing
// head on the frame's crosshead while a pump on the table's lower shelf fills it with water until its wall bursts.
// Four hard-chromed guide pillars stand in the table's top plate (a collar at each foot) and carry the head plate (a nut
// and washer on each pillar's top); a tie-rod cylinder on the head plate drives the ram down through a gland and wiper;
// the ram's coupling carries the crosshead, guided on the pillars by flanged bushings (a wiper at each end, a grease nipple
// each). Under the crosshead, on a flanged stem, the sealing head: a steel body, the gasket on its underside that seals on
// the finish's top, a skirt round the finish down to a carrier on which two jaws slide in under the finish's bead, each
// pushed by a small pneumatic cylinder outside the skirt; on the body's side the water inlet (at the back) and a pressure
// transducer (on the right), its cable and the jaws' air line round the crosshead's front edge to two coils up to a
// junction box under the head plate. The water hose loops from the inlet to a clip on the back right pillar, drops behind
// it, over the drip tray's back rim and the table's back edge, to the test pump on the shelf (a motor, gearbox and
// plunger; a clear reservoir, a 0-60 bar gauge and a bleed valve on it). The cylinder's hoses come down behind the head
// plate, over the table's back edge, to the power pack on the shelf's left half (tank, motor, pump, valve block).
// Invented: no maker, model or rating is real (props/decals.js).
//
// Sizes and places from the bake's meta (glass/bottle.js's M): the table's top at meta.base (its size meta.press.tableSize);
// the pillars meta.press.pillars (x and z +-off from the table's centre, radius r, from the table's top to top; a collar
// r x h at each foot); the sealing head meta.head.shape (its axis meta.head.axis; glass/head.js moves it and makes its
// colliders from the same numbers: the body, stem, gasket, skirt, carrier and jaws drawn here are those shapes, their
// edges rounded inward; the flange, the ports' spot faces, the inlet, the transducer, the jaws' cylinders and the lines
// are drawn only). The drip tray, the bottle and the water stay the bottle's own (glass/bottle.js). Everything else here
// (the routes, the pump, the junction box) is chosen.
//
//   const p = create(THREE, { meta, maps, probes })
//     -> { group, put(y, h, p), sealingHead: true, moving: [meshes], mounts, stats, dispose() }
// put(y, h, p): the crosshead's underside at world height y and the head's state h = headAt(meta.head, t) (glass/head.js:
// { y, gasket, jaw, lift }; y here is h.y + shape.body + shape.stem.h): the crosshead, its bushings and the head follow
// y, the gasket takes h.gasket's thickness, the jaws slide out by jaws.open (1 - h.jaw), the ram's length, the coils and
// the water hose's loop stretch to it; p the water's pressure then (Pa, gauge: pressureAt(meta.head, t); 0 if not given),
// which the pump's gauge needle reads. probes: the page's reflection probes (ctx.probes; null: none), the rig taking the
// one nearest it. mounts: { head, sealing, transducer, junction, gauge, pumpGauge, pump, station, hoses }, hoses: [{ name,
// pts (the centreline, world, every centimetre or so; the water hose as the bottle hangs), r }].
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { use, Batch, rbox, extrude, outline, rect, circle, lathe, hexPrism, tube, helix, at, sidesFor } from './geo.js';
import { propMaterials } from './mats.js';
import { propDecals } from './decals.js';
import { capScrew, fitting, hose, weldLine } from './hardware.js';
import { headAt } from '../glass/head.js';

const FRAME = 0x4a5560;   // the frame's enamel (the bottle's module's colour for it, kept)
const BARREL = 0x141517;  // the cylinder's black

export function create(THREE, { meta, maps = {}, probes = null } = {}) {
  use(THREE);
  const X = meta.base[0], T = meta.base[1], Z = meta.base[2], F = meta.at?.[1] ?? 0;
  const M = propMaterials(THREE, { maps, probes, at: [X, T + 0.4, Z] }), D = propDecals(THREE);
  const ts = meta.press.tableSize, P = meta.press.pillars, off = P.off, colR = P.r, pillarTop = T + P.top;
  const group = new THREE.Group(); group.name = 'props:bottle-press';
  const B = new Batch(), paint = M.paint(FRAME), dark = M.paint(BARREL, { rough: 0.5 });
  // (the head plate 80 mm thick under the pillars' nuts, its underside 0.75 m over the table for pillars 0.87 m tall)
  const headT = 0.08, headW = 0.6, headY = pillarTop - 0.04 - headT;
  // a matrix taking +y (turned parts and hex bodies are built along it) to dir at p; and a point along a direction
  const toward = (p, dir) => { const d = new THREE.Vector3(...dir).normalize(); return new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d), new THREE.Vector3(1, 1, 1)); };
  const shift = (m, y) => m.clone().multiply(new THREE.Matrix4().makeTranslation(0, y, 0));
  const along3 = (p, d, s) => [p[0] + d[0] * s, p[1] + d[1] * s, p[2] + d[2] * s];
  // a hose's centreline as the tube draws it (geo.js: the same curve), every centimetre or so, for mounts.hoses
  const centreline = pts => { const c = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)), false, 'catmullrom', 0.5); return c.getSpacedPoints(Math.max(8, Math.ceil(c.getLength() / 0.01))).map(v => [v.x, v.y, v.z].map(x => +x.toFixed(4))); };
  const hoses = [];

  // ---- the table: a 30 mm top plate on a welded skirt, square-tube legs on levelling feet, a lower frame and a shelf
  const topT = 0.03, skH = ts[1] - topT, legW = 0.08, inset = 0.07, footH = 0.05;
  B.add(rbox(ts[0], topT, ts[2], { r: 0.004, seg: 2 }), paint, at(X, T - topT / 2, Z));
  const sx0 = ts[0] / 2 - 0.034, sz0 = ts[2] / 2 - 0.034;
  for (const s of [-1, 1]) {
    B.add(rbox(2 * sx0 + 0.008, skH, 0.008, { r: 0.002, seg: 2 }), paint, at(X, T - topT - skH / 2, Z + s * sz0));
    B.add(rbox(0.008, skH, 2 * sz0 - 0.008, { r: 0.002, seg: 2 }), paint, at(X + s * sx0, T - topT - skH / 2, Z));
  }
  weldLine(B, M.weld(FRAME), [[X - sx0, T - topT, Z + sz0 + 0.005], [X + sx0, T - topT, Z + sz0 + 0.005]], 0.003);
  const lx = ts[0] / 2 - inset, lz = ts[2] / 2 - inset, legTop = T - topT, legBot = F + footH + 0.008, legH = legTop - legBot;
  for (const ax of [-1, 1]) for (const az of [-1, 1]) {
    const x = X + ax * lx, z = Z + az * lz;
    B.add(rbox(legW, legH, legW, { r: 0.006, seg: 2 }), paint, at(x, legBot + legH / 2, z));
    B.add(rbox(0.11, 0.008, 0.11, { r: 0.002, seg: 2 }), paint, at(x, F + footH + 0.004, z));
    // the levelling foot: a rubber pad under a swivel disc, the threaded stud, its lock nut
    B.add(lathe([[0, 0], [0.038, 0, 0.003], [0.036, 0.012, 0.002], [0, 0.012]], { sides: 28 }), M.rubber, at(x, F, z));
    B.add(lathe([[0, 0], [0.034, 0, 0.0015], [0.034, 0.006, 0.0015], [0.012, 0.012, 0.002], [0, 0.012]], { sides: 28 }), M.zinc, at(x, F + 0.012, z));
    B.add(lathe([[0.008, 0], [0.008, footH - 0.022]], { sides: 12 }), M.zinc, at(x, F + 0.022, z));
    B.add(hexPrism(0.024, 0.01), M.zinc, at(x, F + footH - 0.016, z, 0, 0.4 * ax * az, 0));
  }
  // the lower frame (rectangular tube between the legs) and its shelf
  const fy = F + 0.16, shelfY = fy + 0.03;
  for (const s of [-1, 1]) {
    B.add(rbox(2 * lx - legW, 0.06, 0.04, { r: 0.004, seg: 2 }), paint, at(X, fy, Z + s * lz));
    B.add(rbox(0.04, 0.06, 2 * lz - legW, { r: 0.004, seg: 2 }), paint, at(X + s * lx, fy, Z));
  }
  B.add(rbox(2 * lx - 0.02, 0.01, 2 * lz - 0.02, { r: 0.002, seg: 2 }), paint, at(X, shelfY + 0.005, Z));
  // its plate on the front skirt: the station's number, and the rating
  B.add(D.quad('station-B1', 0.06, 0.06), M.decal(D.texture), at(X - 0.42, T - topT - skH / 2, Z + sz0 + 0.0045));
  B.add(D.quad('rating', 0.08, 0.04), M.decal(D.texture), at(X + 0.42, T - topT - skH / 2, Z + sz0 + 0.0045));

  // ---- the pillars: hard chrome, a machined collar at each foot (two set screws), a washer and nut on top of the head
  const Cr = P.collar.r, Ch = P.collar.h;
  for (const ax of [-1, 1]) for (const az of [-1, 1]) {
    const x = X + ax * off, z = Z + az * off;
    B.add(lathe([[colR, T], [colR, pillarTop - 0.004, 0], [colR - 0.002, pillarTop, 0], [0, pillarTop]], { sides: 40 }), M.chrome, at(x, 0, z));
    B.add(lathe([[colR + 0.0003, 0], [Cr, 0, 0.0015], [Cr, Ch - 0.002, 0.0015], [colR + 0.0003, Ch, 0.001]], { sides: 40 }), M.machined, at(x, T, z));
    for (const k of [-1, 1]) capScrew(B, M, [x + k * Cr, T + Ch * 0.43, z], [k, 0, 0], { d: 0.004 });
    B.add(lathe([[colR + 0.0005, 0], [0.036, 0, 0.0008], [0.036, 0.005, 0.0008], [colR + 0.0005, 0.005]], { sides: 32 }), M.zinc, at(x, headY + headT, z));
    B.add(hexPrism(0.06, 0.026, { bevel: 0.0015, corner: 0.0018 }), M.blackOxide, at(x, headY + headT + 0.005, z, 0, 0.2 * ax + 0.1 * az, 0));
  }

  // ---- the head plate: a thick plate on the pillars, its edges broken; the cylinder on it, the gland under it
  B.add(rbox(headW, headT, headW, { r: 0.006, seg: 2 }), paint, at(X, headY + headT / 2, Z));
  B.add(D.quad('warn-crush', 0.12, 0.06), M.decal(D.texture), at(X + 0.12, headY + headT / 2, Z + headW / 2 + 0.0006));
  const cyB = headY + headT, capW = 0.17, capT = 0.03, barH = 0.16, flT = 0.02, cyT = cyB + flT + capT * 2 + barH;
  B.add(rbox(0.22, flT, 0.22, { r: 0.003, seg: 2 }), dark, at(X, cyB + flT / 2, Z));
  for (const ax of [-1, 1]) for (const az of [-1, 1]) capScrew(B, M, [X + ax * 0.095, cyB + flT, Z + az * 0.095], [0, 1, 0], { d: 0.01 });
  B.add(rbox(capW, capT, capW, { r: 0.004, seg: 2 }), dark, at(X, cyB + flT + capT / 2, Z));
  B.add(rbox(capW, capT, capW, { r: 0.004, seg: 2 }), dark, at(X, cyT - capT / 2, Z));
  B.add(lathe([[0.066, 0], [0.066, barH]], { sides: 48 }), dark, at(X, cyB + flT + capT, Z));
  for (const ax of [-1, 1]) for (const az of [-1, 1]) {
    const tx = X + ax * 0.065, tz = Z + az * 0.065;
    B.add(lathe([[0.008, 0], [0.008, cyT - cyB - flT + 0.02]], { sides: 12 }), M.zinc, at(tx, cyB + flT - 0.004, tz));
    B.add(hexPrism(0.019, 0.012), M.zinc, at(tx, cyT, tz, 0, 0.3 * ax, 0));
  }
  B.add(lathe([[0, 0], [0.022, 0, 0.002], [0.022, 0.018, 0.002], [0, 0.018]], { sides: 24 }), M.blackOxide, at(X, cyT, Z));
  // the pressure gauge on the lower cap's front (its dial invented), on a stem from a fitting
  const gz = Z + capW / 2, gy = cyB + flT + capT / 2;
  fitting(B, M, [X - 0.03, gy, gz], [0, 0, 1], { d: 0.014 });
  B.add(lathe([[0.005, 0], [0.005, 0.03]], { sides: 10 }), M.yellowZinc, at(X - 0.03, gy, gz + 0.012, Math.PI / 2, 0, 0));
  const gaugeAt = [X - 0.03, gy + 0.004, gz + 0.05];
  B.add(lathe([[0, 0], [0.034, 0, 0.004], [0.034, 0.028, 0.003], [0.031, 0.03, 0.001], [0.031, 0.026], [0, 0.026]], { sides: 40 }), M.zinc, at(gaugeAt[0], gaugeAt[1], gaugeAt[2], Math.PI / 2, 0, 0));
  B.add(D.quad('gauge', 0.058, 0.058), M.decal(D.texture), at(gaugeAt[0], gaugeAt[1], gaugeAt[2] + 0.0265));
  // the ports at the caps' back, two hoses down to the table behind it and over its back edge to the power pack
  const backZ = Z - headW / 2, tableBack = Z - ts[2] / 2;
  const unit = { x: X - 0.25, z: Z - 0.42, y: shelfY + 0.01 };
  for (const [py, k] of [[cyT - capT / 2, 0], [cyB + flT + capT / 2, 1]]) {
    const pz = Z - capW / 2, px = X + 0.03 - k * 0.06;
    fitting(B, M, [px, py, pz], [0, 0, -1], { d: 0.016 });
    // (over the head to its back right corner, then in an arc behind the back right pillar, so that from the front the
    // hoses stay hidden behind it and clear of the soft box behind the bottle; in the air over the tray, past its rim; the
    // upper port's hose on the right all the way, over the other where they run side by side off the plate, in front of it
    // down the table's back, so that the two never meet)
    const hx = X + 0.274 - k * 0.03;
    const pts = [[px, py, pz - 0.05], [X + 0.155 - k * 0.032, headY + headT + 0.035 + (1 - k) * 0.032, Z - 0.25], [hx, headY + headT + 0.012 + (1 - k) * 0.026, backZ - 0.03], [hx + 0.005, headY - 0.12, backZ - 0.06], [hx + 0.03, T + 0.25, Z - 0.52], [hx + 0.055, T + 0.06, Z - 0.66], [hx + 0.062, T + 0.016, Z - 0.715], [hx + 0.065, T + 0.0105, Z - 0.745], [hx + 0.065, T + 0.0104, tableBack + 0.016], [hx + 0.065, T + 0.0045, tableBack - 0.0075], [hx + 0.065, T - 0.012, tableBack - 0.0105], [hx + 0.065, T - 0.04, tableBack - 0.02 - k * 0.012], [X + 0.215 - k * 0.03, unit.y + 0.42, tableBack - 0.04 - k * 0.032], [unit.x + 0.12 - k * 0.04, unit.y + 0.36, unit.z - 0.12], [unit.x + 0.12 - k * 0.04, unit.y + 0.3, unit.z - 0.04]];
    hose(B, M, pts, 0.0085);
    hoses.push({ name: `hydraulic ${k ? 'lower' : 'upper'} port`, pts: centreline(pts), r: 0.0085 });
  }
  // the gland under the head, where the ram leaves: a gland nut and the wiper's black lip
  B.add(lathe([[0.031, 0], [0.05, 0, 0.002], [0.05, 0.022, 0.002], [0.031, 0.022]], { sides: 40 }), M.machined, at(X, headY - 0.022, Z));
  B.add(lathe([[0.0302, -0.006], [0.036, -0.006, 0.0015], [0.036, 0.0, 0.001], [0.0302, 0]], { sides: 40 }), M.rubber, at(X, headY - 0.022, Z));
  // the junction box under the head's front right, where the transducer's coiled cable and the jaws' coiled air line end
  // (the jaws' valve inside it), a gland for each
  const jx = X + 0.1825, jy = headY - 0.03, jz = Z + 0.2, coilX = [-0.0175, 0.0175];
  B.add(rbox(0.07, 0.06, 0.045, { r: 0.004, seg: 2 }), M.anodised, at(jx, jy, jz));
  for (const s of [-1, 1]) capScrew(B, M, [jx + s * 0.026, jy, jz + 0.0225], [0, 0, 1], { d: 0.004, button: true });
  for (const cx of coilX) B.add(lathe([[0, 0], [0.007, 0, 0.001], [0.007, 0.012, 0.001], [0.004, 0.016], [0, 0.016]], { sides: 16 }), M.rubber, at(jx + cx, jy - 0.03, jz, Math.PI, 0, 0));

  // ---- the power pack on the shelf: a tank, the motor (cooling ribs) and pump on it, the valve block and its lever
  {
    const { x, y, z } = unit, tW = 0.46, tH = 0.22, tD = 0.3;
    B.add(rbox(tW, tH, tD, { r: 0.006, seg: 2 }), paint, at(x, y + tH / 2, z));
    weldLine(B, M.weld(FRAME), [[x - tW / 2, y + tH, z + tD / 2], [x + tW / 2, y + tH, z + tD / 2]], 0.0025);
    const ribs = [[0, 0], [0.07, 0, 0.004]];
    for (let i = 0; i < 9; i++) { const a = 0.02 + i * 0.022; ribs.push([0.07, a, 0.001], [0.078, a + 0.003, 0.001], [0.078, a + 0.009, 0.001], [0.07, a + 0.012, 0.001]); }
    ribs.push([0.07, 0.23, 0.004], [0.03, 0.24, 0.004], [0, 0.24]);
    const my = y + tH + 0.085;
    B.add(lathe(ribs, { sides: 40, axis: 'x' }), dark, at(x - 0.21, my, z));
    B.add(rbox(0.12, 0.02, 0.1, { r: 0.002, seg: 2 }), dark, at(x - 0.09, y + tH + 0.01, z));
    B.add(lathe([[0.055, 0], [0.055, 0.06, 0.003], [0.035, 0.07, 0.003], [0.035, 0.1, 0.002], [0, 0.1]], { sides: 32, axis: 'x' }), M.machined, at(x + 0.03, my, z));
    B.add(rbox(0.1, 0.08, 0.08, { r: 0.003, seg: 2 }), M.machined, at(x + 0.12, y + tH + 0.04, z - 0.04));
    B.add(tube([[x + 0.15, y + tH + 0.08, z - 0.04], [x + 0.17, y + tH + 0.15, z - 0.02], [x + 0.18, y + tH + 0.2, z]], 0.005, { sides: 10, steps: 12 }), M.zinc);
    B.add(lathe([[0, 0], [0.011, 0, 0.002], [0.011, 0.03, 0.006], [0, 0.03]], { sides: 20 }), M.knob, at(x + 0.18, y + tH + 0.2, z));
    B.add(lathe([[0, 0], [0.025, 0, 0.002], [0.025, 0.02, 0.003], [0, 0.024]], { sides: 24 }), M.rubber, at(x + 0.14, y + tH, z + 0.09));
    B.add(D.quad('warn-pressure', 0.12, 0.06), M.decal(D.texture), at(x + 0.05, y + tH * 0.55, z + tD / 2 + 0.0006));
    // the power cable off along the floor
    B.add(tube([[x - 0.33, my, z], [x - 0.4, my - 0.08, z + 0.05], [x - 0.42, shelfY + 0.02, z + 0.1], [x - 0.5, F + 0.006, z + 0.2], [x - 1.1, F + 0.006, z + 0.15]], 0.006, { sides: 8, steps: 40 }), M.cable);
  }

  // ---- the test pump on the shelf's right half: a skid, the motor (ribbed, a fan cowl) on a foot, the gearbox, the
  // plunger's chrome between it and the cylinder, the cylinder's head block with the outlet (the water hose), the gauge
  // (63 mm, 0-60 bar) on a stem and the bleed valve; on the gearbox a clear reservoir (a litre; about two thirds full),
  // its feed down to the head block. The sizes chosen from photographs of hydrostatic test pumps.
  const pump = { x: X + 0.30, y: shelfY + 0.01, z: Z - 0.42 };
  let pumpGauge, pumpOut;
  {
    const { x, y, z } = pump, sy = y + 0.012, my = sy + 0.062;
    B.add(rbox(0.34, 0.012, 0.21, { r: 0.003, seg: 2 }), paint, at(x, y + 0.006, z));
    const ribs = [[0, 0], [0.05, 0, 0.004]];
    for (let i = 0; i < 7; i++) { const a = 0.018 + i * 0.015; ribs.push([0.05, a, 0.001], [0.056, a + 0.002, 0.0008], [0.056, a + 0.008, 0.0008], [0.05, a + 0.01, 0.001]); }
    ribs.push([0.05, 0.128, 0.003], [0.046, 0.135, 0.002], [0, 0.135]);
    B.add(lathe(ribs, { sides: 36, axis: 'x' }), paint, at(x - 0.165, my, z));
    B.add(lathe([[0, -0.024], [0.04, -0.022, 0.006], [0.053, -0.006, 0.003], [0.053, 0.003]], { sides: 36, axis: 'x' }), dark, at(x - 0.165, my, z));
    B.add(rbox(0.1, 0.018, 0.09, { r: 0.003, seg: 2 }), dark, at(x - 0.095, sy + 0.009, z));
    // the terminal box on the motor, its gland at the back and the power cable down behind the skid, off the shelf's back
    // edge and along the floor
    B.add(rbox(0.05, 0.03, 0.055, { r: 0.003, seg: 2 }), paint, at(x - 0.095, my + 0.064, z));
    B.add(lathe([[0, 0], [0.0065, 0, 0.001], [0.0065, 0.009, 0.001], [0.0052, 0.014], [0, 0.014]], { sides: 14 }), M.rubber, at(x - 0.095, my + 0.064, z - 0.0275, -Math.PI / 2, 0, 0));
    B.add(tube([[x - 0.095, my + 0.064, z - 0.038], [x - 0.095, my + 0.058, z - 0.07], [x - 0.08, y + 0.0047, z - 0.14], [x - 0.06, y + 0.0047, Z - lz + 0.03], [x - 0.055, y - 0.002, Z - lz - 0.015], [x - 0.05, y - 0.03, Z - lz - 0.032], [x - 0.04, F + 0.08, Z - lz - 0.04], [x - 0.02, F + 0.0047, Z - lz - 0.09], [x + 0.25, F + 0.0047, Z - 0.95], [X + 1.2, F + 0.0047, Z - 1.0]], 0.0045, { sides: 8, steps: 60 }), M.cable);
    // the gearbox, the plunger between it and the cylinder (a gland nut where it enters), two tie rods to the head block
    B.add(rbox(0.07, 0.12, 0.13, { r: 0.006, seg: 2 }), dark, at(x, sy + 0.06, z));
    B.add(lathe([[0.008, 0], [0.008, 0.03]], { sides: 20, axis: 'x' }), M.chrome, at(x + 0.032, my, z));
    B.add(lathe([[0.0085, 0], [0.014, 0, 0.001], [0.014, 0.008, 0.001], [0.0085, 0.008]], { sides: 24, axis: 'x' }), M.zinc, at(x + 0.057, my, z));
    B.add(lathe([[0.012, 0], [0.024, 0, 0.002], [0.024, 0.06, 0.002], [0.02, 0.06]], { sides: 36, axis: 'x' }), M.machined, at(x + 0.065, my, z));
    for (const s of [-1, 1]) {
      B.add(lathe([[0.004, 0], [0.004, 0.14]], { sides: 10, axis: 'x' }), M.zinc, at(x + 0.03, my + s * 0.025, z + s * 0.025));
      B.add(hexPrism(0.012, 0.006), M.zinc, at(x + 0.165, my + s * 0.025, z + s * 0.025, 0, 0, -Math.PI / 2));
    }
    B.add(rbox(0.04, 0.07, 0.07, { r: 0.003, seg: 2 }), M.machined, at(x + 0.145, my, z));
    // the outlet at the head block's back: the water hose's fitting
    fitting(B, M, [x + 0.145, my, z - 0.035], [0, 0, -1], { d: 0.012, ferrule: true });
    pumpOut = [x + 0.145, my, z - 0.065];
    // the gauge on its stem from the block's top, the dial to the front; the bleed valve on the block's front, its spout
    // down
    fitting(B, M, [x + 0.145, my + 0.035, z + 0.009], [0, 1, 0], { d: 0.009 });
    B.add(lathe([[0.004, 0], [0.004, 0.02]], { sides: 10 }), M.yellowZinc, at(x + 0.145, my + 0.042, z + 0.009));
    pumpGauge = [x + 0.145, my + 0.0915, z - 0.004];
    B.add(lathe([[0, 0], [0.0315, 0, 0.003], [0.0315, 0.024, 0.0025], [0.0285, 0.026, 0.0008], [0.0285, 0.022], [0, 0.022]], { sides: 40 }), M.zinc, at(pumpGauge[0], pumpGauge[1], pumpGauge[2], Math.PI / 2, 0, 0));
    B.add(D.quad('gauge-60', 0.054, 0.054), M.decal(D.texture), at(pumpGauge[0], pumpGauge[1], pumpGauge[2] + 0.0225));
    const vm = toward([x + 0.145, my - 0.012, z + 0.035], [0, 0, 1]);
    B.add(hexPrism(0.014, 0.012, { bevel: 0.0007, corner: 0.0008 }), M.yellowZinc, vm);
    B.add(lathe([[0.0045, 0], [0.0045, 0.008, 0.0005], [0.003, 0.0085], [0.003, 0.012]], { sides: 14 }), M.zinc, shift(vm, 0.012));
    B.add(lathe([[0.003, 0], [0.009, 0, 0.001], [0.009, 0.004, 0.0008], [0.0075, 0.011, 0.002], [0, 0.0115]], { sides: 20 }), M.knob, shift(vm, 0.016));
    B.add(lathe([[0.0024, 0], [0.0024, 0.014, 0.0004], [0.0014, 0.0145]], { sides: 10 }), M.zinc, at(x + 0.145, my - 0.012 - 0.004, z + 0.041, Math.PI, 0, 0));
    // the reservoir on a bracket on the gearbox: a clear tank (r 50 mm, 130 mm: 1.0 L), the water in it, a screw cap; its
    // feed from the side near the bottom, round behind the gauge to the head block's top
    const rb0 = sy + 0.126;
    B.add(rbox(0.11, 0.006, 0.12, { r: 0.002, seg: 2 }), dark, at(x, rb0 - 0.003, z));
    B.add(lathe([[0, 0], [0.05, 0, 0.004], [0.05, 0.13, 0.004], [0.022, 0.134, 0.002], [0.022, 0.142]], { sides: 40 }), M.clear, at(x, rb0, z));
    B.add(lathe([[0, 0.003], [0.0485, 0.003], [0.0485, 0.088], [0, 0.088]], { sides: 40 }), M.clear, at(x, rb0, z));
    B.add(lathe([[0.021, 0], [0.025, 0, 0.002], [0.025, 0.016, 0.002], [0, 0.017]], { sides: 28 }), dark, at(x, rb0 + 0.139, z));
    B.add(lathe([[0, 0], [0.006, 0, 0.0008], [0.006, 0.008, 0.0008], [0, 0.008]], { sides: 14, axis: 'x' }), dark, at(x + 0.046, rb0 + 0.012, z));
    B.add(tube([[x + 0.052, rb0 + 0.012, z], [x + 0.07, rb0 + 0.012, z - 0.008], [x + 0.105, rb0 + 0.004, z - 0.025], [x + 0.128, my + 0.05, z - 0.025], [x + 0.13, my + 0.033, z - 0.025]], 0.0035, { sides: 10, steps: 24 }), M.zinc);
  }
  // ---- the water hose's fixed run: from the clip on the back right pillar (where the loop from the head ends) down
  // behind the pillar, so that from the front it stays hidden behind it (as the hydraulic hoses do, below them), over the
  // tray's back rim, along the table behind the rim (lower than it, hidden), over the table's back edge, down behind the
  // table's skirt and forward under it to the pump's outlet
  const S = meta.head.shape, inl = S.inlet, rH = inl.hose / 2;
  const hb = S.body + S.stem.h, H0 = -hb;   // (the head's frame: y up from the body's underside, -hb in the crosshead's)
  const hHold = headAt(meta.head, meta.head.tLifted), yHold = hHold.y + hb;   // (the crosshead as the bottle hangs)
  const yI = hHold.y + inl.y, clip = [X + off, yI - 0.055, Z - off - colR - 0.0095];
  {
    const q = [clip, [clip[0] + 0.0005, clip[1] - 0.035, clip[2] - 0.003], [X + 0.247, T + 0.18, Z - 0.31], [X + 0.268, T + 0.11, Z - 0.41], [X + 0.29, T + 0.065, Z - 0.52], [X + 0.305, T + 0.0395, Z - 0.6],
      [X + 0.297, T + 0.022, Z - 0.64], [X + 0.28, T + 0.0085, Z - 0.69], [X + 0.274, T + 0.0072, Z - 0.725], [X + 0.268, T + 0.007, Z - 0.76], [X + 0.266, T + 0.007, tableBack + 0.01], [X + 0.265, T + 0.003, tableBack - 0.006], [X + 0.265, T - 0.012, tableBack - 0.0075], [X + 0.265, T - 0.03, tableBack - 0.0075], [X + 0.268, T - 0.09, Z - 0.795],
      [X + 0.28, T - 0.27, Z - 0.79], [X + 0.32, T - 0.39, Z - 0.74], [X + 0.38, pumpOut[1] + 0.03, Z - 0.64], [pumpOut[0] - 0.003, pumpOut[1] + 0.006, Z - 0.53], [pumpOut[0], pumpOut[1], pumpOut[2] - 0.025], pumpOut];
    B.add(tube(q, rH, { sides: 12, steps: 160 }), M.hose);
    hoses.push({ name: 'water, the clip to the pump', pts: centreline(q), r: rH });
    // the clip: a band round the pillar, the hose's ring on its back
    B.add(lathe([[colR + 0.0002, -0.007], [colR + 0.0028, -0.007, 0.0006], [colR + 0.0028, 0.007, 0.0006], [colR + 0.0002, 0.007]], { sides: 40 }), M.zinc, at(X + off, clip[1], Z - off));
    B.add(lathe([[rH + 0.0002, -0.006], [rH + 0.0022, -0.006, 0.0005], [rH + 0.0022, 0.006, 0.0005], [rH + 0.0002, 0.006]], { sides: 20 }), M.zinc, at(clip[0], clip[1], clip[2]));
  }
  B.build(group, { name: 'bottle-press' });

  // ---- what moves with the crosshead (its underside at y 0 here): the crosshead and its bushings, the ram's coupling,
  // the sealing head and everything on it, the lines to the coils' foot
  const moving = [];
  const mk = (g, m, name, parent = group) => { const o = new THREE.Mesh(g, m); o.name = `bottle-press:${name}`; o.castShadow = o.receiveShadow = true; o.userData.moving = true; parent.add(o); moving.push(o); return o; };
  const PB = new Batch(), chT = 0.045, chW = 0.58;
  // the crosshead: a plate across the pillars (holes for them), a flanged bushing at each with a wiper either end
  const holes = [];
  for (const ax of [-1, 1]) for (const az of [-1, 1]) holes.push(circle(0.028, 40, [ax * off, az * off]));
  const ch = extrude(outline(rect(chW, chW), 0.014, { seg: 3 }), chT, { bevel: 0.0025, seg: 2, holes, axis: 'y' });
  PB.add(ch, M.paint(FRAME, { space: 'object' }), null);
  for (const ax of [-1, 1]) for (const az of [-1, 1]) {
    const x = ax * off, z = az * off;
    PB.add(lathe([[colR + 0.0006, -0.03], [0.04, -0.03, 0.002], [0.04, 0, 0], [0.052, 0, 0.002], [0.052, 0.012, 0.002], [0.04, 0.012, 0], [0.04, chT + 0.03, 0.002], [colR + 0.0006, chT + 0.03]], { sides: 40 }), M.machinedMoving, at(x, 0, z));
    for (const y of [-0.036, chT + 0.03]) PB.add(lathe([[colR + 0.0002, 0], [0.034, 0, 0.001], [0.034, 0.006, 0.001], [colR + 0.0002, 0.006]], { sides: 32 }), M.rubber, at(x, y, z));
    for (let k = 0; k < 3; k++) { const a = Math.PI / 4 + (ax * az > 0 ? 0 : Math.PI / 2) + k * 2.1; capScrew(PB, M, [x + 0.046 * Math.cos(a), 0.012, z + 0.046 * Math.sin(a)], [0, 1, 0], { d: 0.005 }); }
    // the grease nipple on the housing, facing out from the frame's middle
    const a = Math.atan2(az, ax), nx = x + 0.04 * Math.cos(a), nz = z + 0.04 * Math.sin(a);
    // (a hex body out of the housing, the nipple's ball end beyond it: both along the outward direction, Ry(-a) taking +x
    // to it)
    PB.add(hexPrism(0.01, 0.007), M.yellowZinc, at(nx, chT + 0.012, nz, 0, -a, -Math.PI / 2));
    PB.add(lathe([[0, 0], [0.003, 0, 0.0005], [0.003, 0.006], [0.0042, 0.008, 0.001], [0.0042, 0.011, 0.001], [0, 0.012]], { sides: 12, axis: 'x' }), M.yellowZinc, at(nx + 0.007 * Math.cos(a), chT + 0.012, nz + 0.007 * Math.sin(a), 0, -a, 0));
  }
  // the ram's coupling on the crosshead (a flange and a hex), the crush warning on the crosshead's front edge
  PB.add(lathe([[0, 0], [0.06, 0, 0.002], [0.06, 0.016, 0.002], [0.034, 0.016, 0.002], [0.034, 0.03], [0, 0.03]], { sides: 48 }), M.machinedMoving, at(0, chT, 0));
  for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3 + 0.26; capScrew(PB, M, [0.048 * Math.cos(a), chT + 0.016, 0.048 * Math.sin(a)], [0, 1, 0], { d: 0.006 }); }
  PB.add(hexPrism(0.05, 0.016, { bevel: 0.001, corner: 0.0012 }), M.chrome, at(0, chT + 0.03, 0));
  PB.add(D.quad('warn-crush', 0.08, 0.04), M.decal(D.texture), at(0.13, chT / 2, chW / 2 + 0.0006));

  // ---- the sealing head (meta.head.shape, in its frame: H0 + y here). The body and the stem up to the crosshead, a flange
  // there (four cap screws up into the crosshead); the skirt and the jaws' carrier one L-section ring under the body
  const R = S.R, cb = S.carrier.bottom, jb = S.jaws.bottom, jt = S.jaws.top, flR = 0.034, fT = 0.01;
  PB.add(lathe([[0, 0], [R, 0, 0.0006], [R, S.body, 0.0015], [S.stem.r, S.body, 0.003], [S.stem.r, hb - fT, 0.002], [flR, hb - fT, 0.0012], [flR, hb, 0], [0, hb]], { sides: 64 }), M.machinedMoving, at(0, H0, 0));
  for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + k * Math.PI / 2; capScrew(PB, M, [0.026 * Math.cos(a), -fT, 0.026 * Math.sin(a)], [0, -1, 0], { d: 0.005 }); }
  const sIn = S.skirt.rIn, cIn = S.carrier.rIn, cMid = (cIn + R) / 2;
  PB.add(lathe([[cMid, -cb], [R, -cb, 0.0006], [R, 0, 0.0006], [sIn, 0, 0.0004], [sIn, -jb, 0], [cIn, -jb, 0.0005], [cIn, -cb, 0.0005], [cMid, -cb]], { sides: 64 }), M.machinedMoving, at(0, H0, 0));
  // the ports' spot faces: a boss for each, 0.8 mm proud of the body's side, its fitting's hex on it
  const tr = S.transducer, port = (d, y, s) => [d[0] * (R + s), H0 + y, d[2] * (R + s)];
  for (const [d, y, r] of [[tr.dir, tr.y, tr.hex / 2 / Math.cos(Math.PI / 6) + 0.0008], [inl.dir, inl.y, inl.hex / 2 / Math.cos(Math.PI / 6) + 0.0008]]) PB.add(lathe([[r, 0], [r, 0.0048, 0.0006], [0, 0.0048]], { sides: sidesFor(r, 0.0002) }), M.machinedMoving, toward(port(d, y, -0.004), d));
  // the transducer: its hex, the stainless body, the cable's strain relief at the far end
  const tm = toward(port(tr.dir, tr.y, 0.0008), tr.dir), trHex = 0.01;
  PB.add(hexPrism(tr.hex, trHex, { bevel: 0.0008, corner: 0.001 }), M.stainless, tm);
  PB.add(lathe([[tr.d / 2, 0], [tr.d / 2, tr.len, 0.0012], [tr.d / 2 - 0.004, tr.len + 0.0006, 0.0005], [0, tr.len + 0.0006]], { sides: 40 }), M.stainless, shift(tm, trHex));
  PB.add(lathe([[0.0052, 0], [0.0052, 0.004, 0.0006], [0.0034, 0.0125, 0.0008], [0, 0.013]], { sides: 16 }), M.rubber, shift(tm, trHex + tr.len));
  const cable0 = port(tr.dir, tr.y, 0.0008 + trHex + tr.len + 0.009);
  // the inlet: its hex, the hose's crimped ferrule (three crimp ridges round it)
  const im = toward(port(inl.dir, inl.y, 0.0008), inl.dir), fr = rH + 0.0016, fprof = [[rH - 0.0005, 0], [fr, 0, 0.0005]];
  PB.add(hexPrism(inl.hex, inl.len, { bevel: 0.0007, corner: 0.0008 }), M.yellowZinc, im);
  for (let i = 0; i < 3; i++) fprof.push([fr, 0.004 + i * 0.006], [fr - 0.0006, 0.006 + i * 0.006, 0.0005], [fr, 0.008 + i * 0.006]);
  fprof.push([fr, 0.022, 0.0006], [rH + 0.0002, 0.0225]);
  PB.add(lathe(fprof, { sides: 24, seg: 1 }), M.zinc, shift(im, inl.len));
  // the jaws' cylinders (16 mm bore, 40 mm: chosen), one outside the skirt at each side on the jaws' line, under the
  // transducer: a jam nut on the skirt, the front cap, the stainless barrel, the rear cap with its air port to the front
  // and the 4 mm air line up past the transducer to a manifold under the crosshead
  const yA = H0 - (jt + jb) / 2, rC = 0.009, manifold = [0.104, -0.008, 0.12];
  for (const s of [1, -1]) {
    const am = toward([s * (R - 0.0003), yA, 0], [s, 0, 0]);
    PB.add(hexPrism(0.013, 0.0043, { bevel: 0.0005, corner: 0.0006 }), M.zinc, am);
    PB.add(lathe([[0.0055, 0.004], [rC, 0.004, 0.0008], [rC, 0.01, 0.0004], [rC - 0.0004, 0.01]], { sides: 28 }), M.machinedMoving, am);
    PB.add(lathe([[rC - 0.0003, 0.0098], [rC - 0.0003, 0.0362]], { sides: 28 }), M.stainless, am);
    PB.add(lathe([[rC - 0.0004, 0.036], [rC, 0.036, 0.0003], [rC, 0.0425, 0.001], [0.004, 0.044, 0.0008], [0, 0.044]], { sides: 28 }), M.machinedMoving, am);
    const px = s * (R - 0.0003 + 0.0395), pm = toward([px, yA, rC - 0.0008], [0, 0, 1]);
    PB.add(lathe([[0.0032, 0], [0.0032, 0.005, 0.0004], [0.0036, 0.0052], [0.0036, 0.0072, 0.0004], [0.0021, 0.0074]], { sides: 14 }), M.zinc, pm);
    const mIn = [manifold[0] + s * 0.01, manifold[1], manifold[2] - 0.009 - 0.004];
    const route = s > 0
      ? [[px, yA, rC + 0.0058], [px, yA, 0.022], [px + 0.0003, yA + 0.012, 0.03], [0.083, H0 + 0.05, 0.034], [0.086, -0.02, 0.04], [0.09, -0.006, 0.065], [mIn[0] - 0.002, -0.007, 0.09], [mIn[0], mIn[1], mIn[2] - 0.006], mIn]
      : [[px, yA, rC + 0.0058], [px, yA, 0.022], [px - 0.0003, yA + 0.012, 0.03], [-0.083, H0 + 0.05, 0.034], [-0.075, -0.02, 0.045], [-0.04, -0.006, 0.062], [0.02, -0.006, 0.075], [mIn[0] - 0.012, -0.007, 0.092], [mIn[0], mIn[1], mIn[2] - 0.006], mIn];
    PB.add(tube(route, 0.002, { sides: 8, steps: 40 }), M.cable);
    PB.add(lathe([[0.0028, 0], [0.0028, 0.004, 0.0004], [0.0021, 0.0045]], { sides: 12 }), M.zinc, toward([mIn[0], mIn[1], manifold[2] - 0.009], [0, 0, -1]));
  }
  // the manifold under the crosshead (two cap screws up into it), its line out of the front with the transducer's cable
  PB.add(rbox(0.036, 0.014, 0.018, { r: 0.0012, seg: 2 }), M.zinc, at(...manifold));
  for (const s of [-1, 1]) capScrew(PB, M, [manifold[0] + s * 0.012, manifold[1] - 0.007, manifold[2]], [0, -1, 0], { d: 0.0035 });
  PB.add(lathe([[0.0028, 0], [0.0028, 0.004, 0.0004], [0.0021, 0.0045]], { sides: 12 }), M.zinc, toward([manifold[0], manifold[1], manifold[2] + 0.009], [0, 0, 1]));
  // the lines round the crosshead's front edge to the coils' foot plate on its top (the cable's coil at coilX[0] from the
  // junction box's middle, the air line's at coilX[1])
  const footY = chT, foot = [jx - X, jz - Z];
  PB.add(tube([cable0, [cable0[0] + 0.012, cable0[1] + 0.001, 0.003], [0.145, -0.068, 0.02], [0.155, -0.04, 0.05], [0.162, -0.014, 0.09], [0.168, -0.007, 0.15], [0.18, -0.006, 0.24], [0.188, -0.004, 0.285], [0.19, 0.01, chW / 2 + 0.008], [0.19, chT - 0.004, chW / 2 + 0.006], [0.18, footY + 0.008, chW / 2 - 0.03], [foot[0] + coilX[0], footY + 0.012, foot[1] + 0.02]], 0.0025, { sides: 8, steps: 80 }), M.cable);
  PB.add(tube([[manifold[0], manifold[1], manifold[2] + 0.0125], [manifold[0], manifold[1], manifold[2] + 0.03], [0.14, -0.006, 0.2], [0.2, -0.005, 0.27], [0.203, 0.008, chW / 2 + 0.006], [0.203, chT - 0.004, chW / 2 + 0.005], [0.2, footY + 0.006, chW / 2 - 0.03], [foot[0] + coilX[1], footY + 0.01, foot[1] + 0.02]], 0.002, { sides: 8, steps: 60 }), M.cable);
  PB.add(rbox(0.06, 0.004, 0.024, { r: 0.0012, seg: 2 }), M.zinc, at(foot[0], footY + 0.002, foot[1]));
  const parts = new THREE.Group(); parts.name = 'bottle-press:moving'; group.add(parts);
  for (const m of PB.build(parts, { name: 'bottle-press:moving' })) { m.userData.moving = true; moving.push(m); }
  parts.userData.moving = true;
  // the gasket (scaled to its thickness each frame from its free 3 mm) and the jaws (each slid out along its own side),
  // under the head in its frame
  const gk = S.gasket, gMid = (gk.port + gk.r) / 2;
  const gasket = mk(lathe([[gMid, -gk.t], [gk.r, -gk.t, 0.0004], [gk.r, 0, 0.0002], [gk.port, 0, 0], [gk.port, -gk.t, 0.0003], [gMid, -gk.t]], { sides: 48 }), M.rubber, 'gasket', parts);
  gasket.position.y = H0;
  // (a jaw: a half ring from its bore r to out, the part on its own side of x = 0; its bore's corners set out so that its
  // flats lie on r, not inside it; its edges rounded 0.4 mm; and the cylinder's rod, in the jaw's steel)
  const NJ = 72, rB = S.jaws.r / Math.cos(Math.PI / NJ), jp = [], jr = [];
  for (let k = 0; k <= NJ / 2; k++) { const a = -Math.PI / 2 + Math.PI * k / (NJ / 2); jp.push([S.jaws.out * Math.cos(a), S.jaws.out * Math.sin(a)]); jr.push(k === 0 || k === NJ / 2 ? 0.0005 : 0); }
  for (let k = NJ / 2; k >= 0; k--) { const a = -Math.PI / 2 + Math.PI * k / (NJ / 2); jp.push([rB * Math.cos(a), rB * Math.sin(a)]); jr.push(k === 0 || k === NJ / 2 ? 0.0004 : 0); }
  const jaws = [1, -1].map(s => {
    const JB = new Batch(), g = extrude(outline(jp, jr, { seg: 2 }), jb - jt, { bevel: 0.0004, seg: 2, axis: 'y' });
    g.translate(0, -jb, 0);
    JB.add(g, M.machinedMoving, s < 0 ? at(0, 0, 0, 0, Math.PI, 0) : null, { cast: true });
    JB.add(lathe([[0.003, 0], [0.003, 0.035, 0.0006], [0, 0.0352]], { sides: 16 }), M.machinedMoving, toward([s * (S.jaws.out - 0.002), -(jt + jb) / 2, 0], [s, 0, 0]), { cast: true });
    const grp = new THREE.Group(); grp.name = `bottle-press:jaw${s > 0 ? '+x' : '-x'}`; grp.position.y = H0; grp.userData.moving = true; parts.add(grp);
    for (const m of JB.build(grp, { name: grp.name })) { m.userData.moving = true; moving.push(m); }
    return { grp, s };
  });
  // the ram: a chrome rod from the coupling up into the gland, its length set each frame (scaled in y)
  const rod = mk(lathe([[0.03, 0], [0.03, 1]], { sides: 40 }), M.chrome, 'ram');
  // the two coils from the crosshead's foot plate up to the junction box (the cable's, and the air line's beside it),
  // stretched to the gap each frame: one mesh
  const turns = 12, pitch = 0.008, coil0 = turns * pitch;
  const coilG = mergeGeometries([helix(0.01, 0.0026, pitch, turns, { sides: 6, perTurn: 16 }), helix(0.0085, 0.002, coil0 / 16, 16, { sides: 6, perTurn: 14 }).translate(coilX[1] - coilX[0], 0, 0)]);
  const coil = mk(coilG, M.cable, 'coil');
  const coilTop = jy - 0.046;
  // the water hose's loop: from the inlet's ferrule back and up, then round to the clip on the back right pillar, drawn as
  // the bottle hangs; each frame its rings move up or down with the crosshead by a weight along it (1 at the inlet, 0 at
  // the clip: smoothstep between, chosen), so the loop takes the 45 mm of the approach and the 5 mm lift
  const inl0 = port(inl.dir, inl.y, 0.0008), hs = s => { const p = along3(inl0, inl.dir, s); return [X + p[0], yHold + p[1], Z + p[2]]; };
  const loopPts = [hs(inl.len + 0.006), hs(inl.len + 0.04), [X + 0.008, yI + 0.006, Z - 0.13], [X + 0.04, yI + 0.016, Z - 0.18], [X + 0.1, yI + 0.02, Z - 0.225], [X + 0.165, yI + 0.012, Z - 0.255], [X + 0.215, yI - 0.008, clip[2] + 0.0015], [clip[0] - 0.003, yI - 0.032, clip[2]], clip];
  const loopSteps = 64, loopSides = 12, loopG = tube(loopPts, rH, { sides: loopSides, steps: loopSteps });
  const loop = mk(loopG, M.hose, 'water-loop');
  const lp = loopG.attributes.position, rest = lp.array.slice(), wOf = new Float32Array(lp.count);
  for (let v = 0; v < lp.count; v++) { const u = Math.floor(v / (loopSides + 1)) / loopSteps, e = Math.min(Math.max((u - 0.12) / 0.73, 0), 1); wOf[v] = 1 - e * e * (3 - 2 * e); }
  loopG.computeBoundingSphere(); loopG.boundingSphere.radius += 0.06;
  hoses.unshift({ name: 'water, the inlet to the clip (as the bottle hangs)', pts: centreline(loopPts), r: rH });
  // the pump gauge's needle, over its dial (decals.js draws 'gauge-60' without one): a tapered blade and its hub, turned
  // to the pressure put is given, the dial's 0-60 bar over 270 degrees clockwise from its lower left as decals.js draws
  // it. It reads p as it is (glass/head.js's pressureAt, the law the page's gauge reads: up at the test's rate to the
  // burst, then gone with it); the needle's own lag and overshoot are not drawn.
  const nL = 0.48 * 0.054 * 0.78, needleG = mergeGeometries([
    extrude(outline([[-0.005, -0.0007], [0, -0.0009], [nL, -0.00025], [nL, 0.00025], [0, 0.0009], [-0.005, 0.0007]], [0.0006, 0, 0.0002, 0.0002, 0, 0.0006], { seg: 2 }), 0.0004, { bevel: 0.0001, seg: 1 }),
    lathe([[0, 0], [0.0019, 0, 0.0002], [0.0019, 0.0012, 0.0004], [0, 0.0012]], { sides: 20, axis: 'z' }),
  ]);
  const needle = new THREE.Mesh(needleG, M.blackOxide);
  needle.name = 'bottle-press:needle'; needle.receiveShadow = true; needle.userData.moving = true;
  needle.position.set(pumpGauge[0], pumpGauge[1], pumpGauge[2] + 0.023); group.add(needle); moving.push(needle);
  const needleAngle = p => -(0.75 + 1.5 * Math.min(Math.max(p / 1e5, 0), 60) / 60) * Math.PI;
  let lastDy = 0, lastP = NaN;
  const h0 = headAt(meta.head, 0);
  const put = (y, h = h0, p = 0) => {
    if (p !== lastP) { needle.rotation.z = needleAngle(p); lastP = p; }
    parts.position.set(X, y, Z);
    const rb = y + chT + 0.046, len = Math.max(headY - 0.022 - rb + 0.004, 0.01);
    rod.position.set(X, rb - 0.002, Z); rod.scale.set(1, len, 1);
    const fy0 = y + footY + 0.014, gap = Math.max(coilTop - fy0, 0.02);
    coil.position.set(X + foot[0] + coilX[0], fy0, Z + foot[1]); coil.scale.set(1, gap / coil0, 1);
    const dx = (jx + coilX[0]) - (X + foot[0] + coilX[0]), dz = jz - (Z + foot[1]);
    coil.rotation.set(Math.atan2(dz, gap), 0, -Math.atan2(dx, gap));
    gasket.scale.set(1, h.gasket / gk.t, 1);
    for (const { grp, s } of jaws) grp.position.x = s * S.jaws.open * (1 - h.jaw);
    const dy = y - yHold;
    if (dy !== lastDy) {
      for (let v = 0; v < lp.count; v++) lp.array[v * 3 + 1] = rest[v * 3 + 1] + dy * wOf[v];
      lp.needsUpdate = true; lastDy = dy;
    }
  };
  put(h0.y + hb, h0);
  let tris = 0;
  group.traverse(o => { if (o.isMesh) tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; });
  let draws = 0; group.traverse(o => { if (o.isMesh) draws++; });
  const mounts = {
    head: [X, headY, Z], sealing: [X, h0.y, Z], transducer: [X + cable0[0], h0.y + hb + cable0[1], Z + cable0[2]], junction: [jx, jy, jz], gauge: gaugeAt, pumpGauge, pump: [pump.x, pump.y, pump.z],
    station: [X - 0.42, T - topT - skH / 2, Z + sz0], hoses,
  };
  return {
    group, put, moving, mounts, sealingHead: true,
    stats: { draws, tris: Math.round(tris) },
    dispose() { group.traverse(o => o.geometry?.dispose()); group.removeFromParent(); },
  };
}
