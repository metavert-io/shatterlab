// A bench press (the can's, the panel's): an H-frame of two rolled I-section columns on a floor plate held by anchor
// bolts, a welded plinth under a machined bed with two T-slots, a welded crown with knee gussets under it, a tie-rod
// hydraulic cylinder on the crown with its hoses (crimped fittings) down to a gauge, and moving with the run: the
// chrome ram (a wiper seal where it leaves the gland), a load cell with its calibration sticker and a coiled cable to a
// junction box on the column, and the platen. Invented: no maker, model or rating is real (props/decals.js).
//
// Places and sizes are set.js's press, so it drops into the same spot: station.centre is the bed's top (the
// item's foot), set.bed the bed's width, set.opening the daylight, the crown's underside at centre.y + opening + 0.12,
// the columns' middles bed / 2 + 0.09 either side.
//
//   const p = create(THREE, { station, maps, probes })  -> { group, put(y), moving: [meshes], mounts, dispose(), stats }
// put(y): the platen's face (its underside) at world height y: the platen, the load cell, the ram and the cable follow
// (set.js's moving handle: main.js calls it with inst.press.platenY(t)). mounts: { bedTop, crownUnder, gauge, junction,
// station }: points STAGE may light or frame.
import { use, Batch, rbox, extrude, outline, lathe, iBeam, hexPrism, tube, helix, at, wrapY } from './geo.js';
import { propMaterials } from './mats.js';
import { propDecals } from './decals.js';
import { bolt, anchor, capScrew, fitting, weldLine, hose, gusset } from './hardware.js';

const FRAME = 0x24476a;    // the frame's enamel (chosen: a machine blue)
const BARREL = 0x141517;   // the cylinder's black

export function create(THREE, { station, maps = {}, probes = null, number = null } = {}) {
  use(THREE);
  const M = propMaterials(THREE, { maps, probes, at: station.centre }), D = propDecals(THREE);
  const c = station.centre, S = station.set;
  const bed = Math.max(S.bed, 0.16), top = c[1] + S.opening + 0.12, colX = bed / 2 + 0.09;
  const group = new THREE.Group(); group.name = `props:press:${station.id}`;
  const B = new Batch(), paint = M.paint(FRAME), dark = M.paint(BARREL, { rough: 0.5 });
  const X = c[0], Z = c[2];

  // ---- the floor plate and its anchors
  const fpW = bed + 0.5, fpD = bed + 0.36, fpT = 0.02;
  B.add(rbox(fpW, fpT, fpD, { r: 0.004, seg: 2 }), paint, at(X, fpT / 2, Z));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) anchor(B, M, [X + sx * (fpW / 2 - 0.045), fpT, Z + sz * (fpD / 2 - 0.045)], { d: 0.016 });

  // ---- the plinth: a welded box under the bed, an access panel with screws on its front, its top flange
  const pW = bed + 0.24, pD = bed + 0.14, pTop = c[1] - 0.04, pH = pTop - 0.012 - fpT;
  B.add(rbox(pW, pH, pD, { r: 0.005, seg: 2 }), paint, at(X, fpT + pH / 2, Z));
  B.add(rbox(pW + 0.03, 0.012, pD + 0.03, { r: 0.003, seg: 2 }), paint, at(X, pTop - 0.006, Z));
  weldLine(B, M.weld(FRAME), [[X - pW / 2, pTop - 0.012, Z + pD / 2 + 0.002], [X + pW / 2, pTop - 0.012, Z + pD / 2 + 0.002]], 0.0035);
  const panW = pW * 0.62, panH = pH * 0.55, panY = fpT + pH * 0.45;
  B.add(rbox(panW, panH, 0.004, { r: 0.0015, seg: 2 }), paint, at(X, panY, Z + pD / 2 + 0.002));
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) capScrew(B, M, [X + sx * (panW / 2 - 0.014), panY + sy * (panH / 2 - 0.014), Z + pD / 2 + 0.004], [0, 0, 1], { d: 0.006, button: true });
  // its stickers: the station plate, the rating plate and the crush warning
  const num = number ?? (station.id === 'press-can' ? 'P1' : 'P2');
  B.add(D.quad(`station-${num}`, 0.06, 0.06), M.decal(D.texture), at(X - pW / 2 + 0.055, pTop - 0.05, Z + pD / 2 + 0.0006));
  B.add(D.quad('warn-crush', 0.1, 0.05), M.decal(D.texture), at(X + pW / 2 - 0.075, pTop - 0.045, Z + pD / 2 + 0.0006));
  // (and the station's number on the right column's web, at the bed's height, where the close shots see it)
  B.add(D.quad(`station-${num}`, 0.034, 0.034), M.decal(D.texture), at(X + colX, c[1] + 0.07, Z + 0.0036));
  B.add(D.quad('rating', 0.1, 0.05), M.decal(D.texture), at(X + panW / 2 - 0.07, panY - panH / 2 + 0.04, Z + pD / 2 + 0.0045));

  // ---- the bed: machined steel, two T-slots across it (x), clear of the item at the middle
  {
    const bw = bed + 0.02, bh = 0.04, y0 = c[1] - bh, so = 0.011, sd = 0.009, tw = 0.019, th = 0.007, zs = bw * 0.3;
    // the bed's section in (z, y), counter-clockwise, its two T-slots cut down from the top
    const hz = bw / 2, pts = [[-hz, 0], [hz, 0], [hz, bh]];
    for (const zc of [zs, -zs]) pts.push([zc + so / 2, bh], [zc + so / 2, bh - sd], [zc + tw / 2, bh - sd], [zc + tw / 2, bh - sd - th], [zc - tw / 2, bh - sd - th], [zc - tw / 2, bh - sd], [zc - so / 2, bh - sd], [zc - so / 2, bh]);
    pts.push([-hz, bh]);
    const radii = pts.map((_, i) => (i < 3 || i === pts.length - 1 ? 0.0025 : 0.0008));
    // (extruded along local z, then turned to run along x: local x becomes world -z, symmetric here)
    const g = extrude(outline(pts, radii, { seg: 2 }), bw, { bevel: 0.0015, seg: 2, axis: 'x' });
    g.translate(-bw / 2, 0, 0);
    B.add(g, M.machined, at(X, y0, Z));
  }

  // ---- the columns: rolled I-sections, the web toward the front (depth along x, flanges across z), on base plates with
  // gussets, from the floor plate to the crown's top
  const colTop = top + 0.2, colH = colTop - fpT;
  for (const sx of [-1, 1]) {
    const cx = X + sx * colX;
    B.add(iBeam(0.07, 0.09, 0.006, 0.009, 0.007, colH, { axis: 'y', bevel: 0.0012 }), paint, at(cx, fpT + colH / 2, Z, 0, Math.PI / 2, 0));
    // base plate, four bolts, two gussets each side of the web
    B.add(rbox(0.16, 0.014, 0.16, { r: 0.003, seg: 2 }), paint, at(cx, fpT + 0.007, Z));
    for (const ax of [-1, 1]) for (const az of [-1, 1]) bolt(B, M, [cx + ax * 0.06, fpT + 0.014, Z + az * 0.06], [0, 1, 0], { d: 0.012, len: 0.012 });
    for (const ax of [-1, 1]) gusset(B, paint, [cx + ax * 0.035, fpT + 0.014, Z], [ax, 0, 0], 0.04, 0.09, 0.006);
  }

  // ---- the crown: a welded box over the columns, knee gussets under it on the inside, a lifting eye, a plate of bolts
  // into each column
  const crW = 2 * colX + 0.16, crH = 0.2, crD = bed + 0.12;
  B.add(rbox(crW, crH, crD, { r: 0.005, seg: 2 }), paint, at(X, top + crH / 2, Z));
  for (const sx of [-1, 1]) {
    const cx = X + sx * colX;
    for (const k of [-1, 1]) for (const yy of [0.05, 0.15]) bolt(B, M, [cx + k * 0.022, top + yy, Z + crD / 2], [0, 0, 1], { d: 0.014, len: 0.006 });
    // knees: triangles in the frame's plane, inside the columns, welded to the column's flange and the crown
    gusset(B, paint, [cx - sx * 0.035, top, Z], [-sx, 0, 0], 0.06, 0.09, 0.008, true);
  }
  B.add(lathe([[0, 0], [0.024, 0, 0.003], [0.024, 0.012, 0.003], [0.012, 0.012], [0, 0.012]], { sides: 24 }), M.zinc, at(X + crW / 2 - 0.06, top + crH, Z));
  B.add(new THREE.TorusGeometry(0.02, 0.006, 10, 24), M.zinc, at(X + crW / 2 - 0.06, top + crH + 0.034, Z, 0, Math.PI / 2, 0));

  // ---- the cylinder on the crown: square end caps, a round barrel, four tie rods with nuts, two ports with fittings
  const cyB = top + crH, capW = 0.17, capT = 0.032, barH = 0.2, cyT = cyB + capT * 2 + barH;
  B.add(rbox(capW, capT, capW, { r: 0.004, seg: 2 }), dark, at(X, cyB + capT / 2, Z));
  B.add(rbox(capW, capT, capW, { r: 0.004, seg: 2 }), dark, at(X, cyT - capT / 2, Z));
  B.add(lathe([[0.072, 0], [0.072, barH]], { sides: 48 }), dark, at(X, cyB + capT, Z));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const tx = X + sx * 0.065, tz = Z + sz * 0.065;
    B.add(lathe([[0.008, 0], [0.008, cyT - cyB + 0.02]], { sides: 12 }), M.zinc, at(tx, cyB - 0.01, tz));
    B.add(hexPrism(0.019, 0.012), M.zinc, at(tx, cyT, tz, 0, 0.3 * sx, 0));
  }
  // ports on the caps' front, a fitting and a hose each, down the right column to the gauge block
  const gaugeAt = [X + colX + 0.075, top - 0.14, Z + 0.02];
  for (const [py, k] of [[cyT - capT / 2, 0], [cyB + capT / 2, 1]]) {
    const pz = Z + capW / 2;
    fitting(B, M, [X + 0.03, py, pz], [0, 0, 1], { d: 0.016 });
    const p0 = [X + 0.03, py, pz + 0.05];
    hose(B, M, [p0, [X + 0.09 + k * 0.025, py - 0.03, pz + 0.1], [X + colX + 0.02 + k * 0.03, top + 0.05, Z + 0.13], [gaugeAt[0] - 0.005 + k * 0.02, gaugeAt[1] + 0.07, gaugeAt[2] + 0.06], [gaugeAt[0] + k * 0.02, gaugeAt[1] + 0.03, gaugeAt[2] + 0.02]], 0.0085);
  }
  // the gauge block on a bracket off the column, a 63 mm gauge on it (its dial invented), and the return line to the floor
  {
    const [gx, gy, gz] = gaugeAt;
    B.add(rbox(0.05, 0.006, 0.07, { r: 0.002, seg: 2 }), paint, at(gx - 0.02, gy - 0.025, gz));
    B.add(rbox(0.05, 0.04, 0.04, { r: 0.003, seg: 2 }), M.machined, at(gx, gy, gz));
    for (const k of [-1, 1]) capScrew(B, M, [gx + k * 0.016, gy + 0.02, gz], [0, 1, 0], { d: 0.005 });
    const gfx = gx, gfy = gy + 0.065, gfz = gz + 0.02;
    B.add(lathe([[0.006, 0], [0.006, 0.04]], { sides: 10 }), M.yellowZinc, at(gfx, gy + 0.02, gz));
    B.add(lathe([[0, 0], [0.034, 0, 0.004], [0.034, 0.028, 0.003], [0.031, 0.03, 0.001], [0.031, 0.026], [0, 0.026]], { sides: 40 }), M.zinc, at(gfx, gfy, gfz - 0.014, Math.PI / 2, 0, 0));
    B.add(D.quad('gauge', 0.058, 0.058), M.decal(D.texture), at(gfx, gfy, gfz + 0.0125));
    hose(B, M, [[gx + 0.025, gy - 0.005, gz], [gx + 0.06, gy - 0.1, gz + 0.05], [gx + 0.08, 0.3, gz + 0.12], [gx + 0.12, 0.012, gz + 0.2], [gx + 0.5, 0.012, gz + 0.35]], 0.0085);
  }
  // a steel rule on the left column's web, beside the travel
  B.add(D.quad('rule-v', 0.3, 0.014), M.decal(D.texture), at(X - colX, c[1] + 0.15, Z + 0.0035, 0, 0, Math.PI / 2));

  // ---- the gland under the crown, where the ram leaves: a gland nut and the wiper's black lip
  B.add(lathe([[0.031, 0], [0.05, 0, 0.002], [0.05, 0.022, 0.002], [0.031, 0.022]], { sides: 40 }), M.machined, at(X, top - 0.022, Z));
  B.add(lathe([[0.0302, -0.006], [0.036, -0.006, 0.0015], [0.036, 0.0, 0.001], [0.0302, 0]], { sides: 40 }), M.rubber, at(X, top - 0.022, Z));
  // the junction box on the left column's inside, where the load cell's coiled cable ends
  const jx = X - colX + 0.035 + 0.03, jy = c[1] + S.opening * 0.72, jz = Z + 0.02;
  B.add(rbox(0.06, 0.08, 0.04, { r: 0.004, seg: 2 }), M.anodised, at(jx, jy, jz));
  for (const sy of [-1, 1]) capScrew(B, M, [jx, jy + sy * 0.028, jz + 0.02], [0, 0, 1], { d: 0.004, button: true });
  B.add(lathe([[0, 0], [0.007, 0, 0.001], [0.007, 0.012, 0.001], [0.004, 0.016], [0, 0.016]], { sides: 16 }), M.rubber, at(jx + 0.008, jy - 0.04, jz, Math.PI, 0, 0));
  const statics = B.build(group, { name: station.id });

  // ---- what moves: the platen, the load cell (on it, its sticker and cable gland), the ram above it, the coiled cable
  const moving = [];
  const mk = (g, m, name) => { const o = new THREE.Mesh(g, m); o.name = `${station.id}:${name}`; o.castShadow = o.receiveShadow = true; o.userData.moving = true; group.add(o); moving.push(o); return o; };
  const PB = new Batch(), plT = 0.035, lcH = 0.042, lcR = 0.046;
  PB.add(rbox(bed, plT, bed, { r: 0.003, seg: 3 }), M.machinedMoving, at(0, plT / 2, 0));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) capScrew(PB, M, [sx * (bed / 2 - 0.025), plT, sz * (bed / 2 - 0.025)], [0, 1, 0], { d: 0.01, counterbore: true });
  PB.add(lathe([[0, 0], [lcR, 0, 0.002], [lcR, lcH, 0.003], [0.026, lcH, 0.002], [0.026, lcH + 0.008, 0.001], [0, lcH + 0.008]], { sides: 48 }), M.stainless, at(0, plT, 0));
  PB.add(lathe([[0.0, 0], [0.006, 0, 0.001], [0.006, 0.018, 0.001], [0, 0.018]], { sides: 12 }), M.blackOxide, at(lcR - 0.002, plT + lcH * 0.5, 0, 0, 0, -Math.PI / 2));
  PB.add(wrapY(D.quad('cal', 0.044, 0.022, 10), lcR + 0.0003), M.decal(D.texture), at(0, plT + lcH * 0.5, 0, 0, 0.35, 0));
  PB.add(hexPrism(0.045, 0.014, { bevel: 0.001 }), M.chrome, at(0, plT + lcH + 0.008, 0));
  // the crush warning on the platen's front edge
  PB.add(D.quad('warn-crush', 0.056, 0.028), M.decal(D.texture), at(bed * 0.28, plT / 2, bed / 2 + 0.0004));
  // the cable: out of the gland, a loop down and back up to the coil's foot on a bracket at the platen's corner
  const footX = -bed / 2 + 0.012, footZ = 0.03;
  PB.add(tube([[lcR + 0.016, plT + lcH * 0.5, 0], [lcR + 0.03, plT + lcH * 0.4, 0.02], [0.02, plT + 0.006, 0.07], [footX + 0.02, plT + 0.006, 0.06], [footX, plT + 0.02, footZ]], 0.0032, { sides: 8, steps: 40 }), M.cable);
  PB.add(rbox(0.02, 0.004, 0.03, { r: 0.0012, seg: 2 }), M.zinc, at(footX, plT + 0.012, footZ));
  const platenParts = new THREE.Group(); platenParts.name = `${station.id}:platen`; group.add(platenParts);
  for (const m of PB.build(platenParts, { name: `${station.id}:platen` })) { m.userData.moving = true; moving.push(m); }
  platenParts.userData.moving = true;
  // the ram: a chrome rod, its length set each frame (its normals lie across y, so scaling y leaves them right)
  const rod = mk(lathe([[0.03, 0], [0.03, 1]], { sides: 40 }), M.chrome, 'ram');
  // the coiled cable from the platen's corner up to the junction box: a coil stretched to the gap each frame
  const coilTurns = 9, coilPitch = 0.009, coil0 = coilTurns * coilPitch;
  const coil = mk(helix(0.009, 0.0026, coilPitch, coilTurns, { sides: 6, perTurn: 16 }), M.cable, 'coil');
  const coilTopY = jy - 0.056;
  const put = y => {
    platenParts.position.set(X, y, Z);
    const rb = y + plT + lcH + 0.022, len = Math.max(top - 0.022 - rb + 0.004, 0.01);
    rod.position.set(X, rb - 0.002, Z); rod.scale.set(1, len, 1);
    const fy = y + plT + 0.02, gap = Math.max(coilTopY - fy, 0.02);
    coil.position.set(X + footX, fy, Z + footZ); coil.scale.set(1, gap / coil0, 1);
    // (the coil's top end is not over its foot: lean it toward the junction box's gland)
    const dx = (jx + 0.008) - (X + footX), dz = jz - (Z + footZ);
    coil.rotation.set(Math.atan2(dz, gap), 0, -Math.atan2(dx, gap));
  };
  put(c[1] + S.platenFrom);
  let tris = B.tris + PB.tris;
  for (const o of [rod, coil]) tris += o.geometry.index.count / 3;
  const mounts = { bedTop: [X, c[1], Z], crownUnder: [X, top, Z], gauge: [gaugeAt[0], gaugeAt[1] + 0.065, gaugeAt[2] + 0.03], junction: [jx, jy, jz], station: [X, fpT, Z + pD / 2] };
  return {
    group, put, moving, mounts,
    stats: { draws: statics.length + platenParts.children.length + 2, tris: Math.round(tris) },
    dispose() { group.traverse(o => o.geometry?.dispose()); group.removeFromParent(); },
  };
}

