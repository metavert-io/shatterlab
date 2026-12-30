// The lab: an invented high-speed-camera studio. A dark seamless backdrop with a measurement grid on it (crash-test boards:
// 10 cm lines, 50 cm lines, metres numbered, quartered calibration targets), a polished concrete floor, a steel rail along
// the line with each station's stand bolted to it, the air cannon at the start, and the hard key and rim lights on their
// stands. Everything from lab.json (the stations' places); every material is made here once and never swapped.
//
//   const set = buildSet(THREE, scene, lab, { maps })  -> { lights, materials, standOf(id) -> Group, cannon, update(t),
//   floorOpen (a uniform, 0-1: the floor's fade relaxed for the free camera; stage/walk.js sets it) }
// maps: Poly Haven's photographed materials by name (shared/assets.js materialMaps: floor, board, paint); a name not
// fetched keeps the procedural look.
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RectAreaLightTexturesLib } from 'three/addons/lights/RectAreaLightTexturesLib.js';
import { buildRoom, hallOf } from './room.js';
import { createFixtures } from './fixtures.js';
import { props as PROPS, createFixtures as propFixtures } from '../props/index.js';
import { wear } from 'daedala/nodes/wear';
import {
  Fn, vec2, vec3, float, mix, smoothstep, abs, fract, fwidth, min, max, saturate, positionWorld, positionLocal, normalWorld, dot, normalize, cameraPosition,
  mx_noise_float, mx_fractal_noise_float, uniform, texture, uv, step, length, clamp, normalMap, triplanarTexture, luminance, vec4, output,
} from 'three/tsl';

export function buildSet(THREE, scene, labIn, { maps = {}, floorFade = null, cycI = 6, shadowRadius = 2.5, withRoom = true, withProps = true, withWear = true, shadowMin = 0.04, softWarm = 0.65, rimRatio = 0.6, rimGel = 0xc4d6ff, probes = null } = {}) {
  // (the line's stations; the set pieces, off the line, are drawn at the end)
  const sets = labIn.stations.filter(s => s.set), lab = { ...labIn, stations: labIn.stations.filter(s => !s.set) };
  const S = lab.studio, materials = [];
  const mat = m => (materials.push(m), m);
  const group = new THREE.Group(); group.name = 'lab'; scene.add(group);

  // ---------------------------------------------------------------- floor: polished concrete
  const floorMat = mat(new THREE.MeshStandardNodeMaterial({ metalness: 0 }));
  {
    const p = positionWorld.xz;
    const big = mx_fractal_noise_float(vec3(p.mul(0.18), 0.7), 4, 2.0, 0.55).mul(0.5).add(0.5);
    const mid = mx_fractal_noise_float(vec3(p.mul(1.7), 3.1), 3, 2.1, 0.5).mul(0.5).add(0.5);
    const fleck = smoothstep(0.74, 0.86, mx_noise_float(vec3(p.mul(46.0), 1.3)).mul(0.5).add(0.5));
    // saw-cut control joints every 3 m
    const jx = smoothstep(0.004, 0.0, abs(fract(p.x.div(3).add(0.5)).sub(0.5)).mul(3)), jz = smoothstep(0.004, 0.0, abs(fract(p.y.div(3).add(0.5)).sub(0.5)).mul(3));
    const joint = max(jx, jz);
    const base = mix(vec3(0.07, 0.068, 0.066), vec3(0.135, 0.125, 0.112), big).mul(mid.mul(0.18).add(0.9));
    floorMat.colorNode = mix(base, vec3(0.22, 0.215, 0.21), fleck.mul(0.3)).mul(joint.mul(-0.6).add(1));
    // polished: low roughness with trowel swirls and wear, so the lights streak across it
    floorMat.roughnessNode = mix(float(0.3), float(0.55), saturate(mid.mul(0.8).add(big.mul(0.5)).sub(0.45))).add(joint.mul(0.4));
    // photographed: Poly Haven's worn concrete floor, 2.4 m a tile in world space, its colour darkened to a studio's
    // sealed grey, its roughness map remapped to a polished floor's 0.12-0.5 (the trowel's swirls and the wear patches
    // show in the reflections), its normal map at half strength, its AO in the indirect light; the joints kept
    const F = maps.floor;
    if (F?.ok) {
      const fuv = vec2(positionWorld.x, positionWorld.z.negate()).div(2.4);
      const fc = texture(F.map, fuv).rgb, fo = texture(F.orm, fuv);
      floorMat.colorNode = fc.mul(0.46).mul(big.mul(0.25).add(0.85)).mul(joint.mul(-0.6).add(1));
      floorMat.roughnessNode = fo.g.mul(0.42).add(0.1).add(joint.mul(0.4));
      floorMat.normalNode = normalMap(texture(F.normalMap, fuv), vec2(0.5));
      floorMat.aoNode = fo.r;
    }
  }
  // the slab runs on past the layout's floor into the dark: drawn RUN m further each way, its light (all of it: the
  // reflections too) thinning to black over the first FADE m beyond the floor's edges, so no camera sees the slab end (a
  // hard line against the black: the end shot's crane looks down the lab to its far end) (chosen: 22 m on, 14 m of fade).
  // And from the lens, the same way from every camera: the polished floor seen low (a few degrees under the lens's level)
  // mirrors the bright studio light at a grazing angle, pale grey out to wherever it stops, so its light also falls with
  // how low it lies in view, from 16 degrees under the lens's level to gone at 2.5 (for a lens 1.4 m up: 5 m out to 32),
  // and with distance itself from 20 m to gone at 44 (the wides' cranes, 3-5 m up, see the line's far end 24-29 m off).
  // The product squared: the light has to fall far before the tone map shows it falling, and squared it fades evenly
  // down the frame instead of holding pale to its last rows. ?floorfade=A0,A1,D0,D1,P to try others
  const floorOpen = uniform(0);
  const fl = S.floor, RUN = 22, FADE = 14, fw = fl.max[0] - fl.min[0] + 2 * RUN, fd = fl.max[2] - fl.min[2] + 2 * RUN;
  {
    const ox = max(float(fl.min[0]).sub(positionWorld.x), positionWorld.x.sub(fl.max[0])).max(0);
    const oz = max(float(fl.min[2]).sub(positionWorld.z), positionWorld.z.sub(fl.max[2])).max(0);
    const slab = float(1).sub(smoothstep(0, FADE, length(vec2(ox, oz))));
    const ff = String(floorFade ?? '').split(',').map(Number), deg = Math.PI / 180;
    const [A0, A1, D0, D1, P] = ff.length === 5 && ff.every(Number.isFinite) ? ff : [16, 2.5, 20, 44, 2];
    const dist = length(positionWorld.sub(cameraPosition)), below = cameraPosition.y.sub(fl.y).div(dist);   // the sine of the angle under the lens's level
    const low = smoothstep(Math.sin(A1 * deg), Math.sin(A0 * deg), below), far = float(1).sub(smoothstep(D0, D1, dist));
    // (the free camera, walked to knee height and about the hall, reads the floor out to the hall's walls: floorOpen
    // eases from 0, the tour's fade above, to 1 once the camera is the user's (stage/walk.js), and back to 0 the
    // moment the tour has it again; at 1 only the slab past the hall's walls fades, over 6 m, where the front is open)
    const h = hallOf(labIn), hx = max(float(h.left).sub(positionWorld.x), positionWorld.x.sub(h.right)).max(0), hz = max(float(h.back).sub(positionWorld.z), positionWorld.z.sub(h.front)).max(0);
    const inHall = float(1).sub(smoothstep(0, 6, length(vec2(hx, hz))));
    floorMat.outputNode = vec4(output.rgb.mul(mix(slab.mul(low).mul(far).pow(P), inHall, floorOpen)), output.a);
  }
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(fw, fd).rotateX(-Math.PI / 2), floorMat);
  floor.position.set((fl.min[0] + fl.max[0]) / 2, 0, (fl.min[2] + fl.max[2]) / 2);
  floor.receiveShadow = true; group.add(floor);

  // ---------------------------------------------------------------- the backdrop: a seamless cove with the grid printed on it
  const B = S.backdrop;
  const coveMat = mat(new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.92 }));
  {
    // the grid lives in the backdrop's own (x, height-along-the-surface) coordinates, carried as uv
    const u = uv().x, v = uv().y;
    const wx = u, wy = v;
    const line = (coord, period, width) => { const c = coord.div(period), f = abs(fract(c.add(0.5)).sub(0.5)).mul(period), w = fwidth(coord).mul(0.75).add(width); return smoothstep(w, w.mul(0.4), f); };
    const minor = max(line(wx, B.grid.minor, 0.0012), line(wy, B.grid.minor, 0.0012));
    const major = max(line(wx, B.grid.major, 0.0035), line(wy, B.grid.major, 0.0035));
    const metre = max(line(wx, 1.0, 0.007), line(wy, 1.0, 0.007));
    const on = smoothstep(0.05, 0.6, wy).mul(smoothstep(B.height - 0.3, B.height - 0.8, wy));   // the print stops short of the edges
    const grime = mx_fractal_noise_float(vec3(wx.mul(0.6), wy.mul(0.6), 2.0), 3, 2.0, 0.5).mul(0.5).add(0.5);
    // painted flats: 1.22 x 2.44 m boards butted together, their seams filled and painted over (a hairline that still
    // shows, a little darker and rougher), kick marks and scuffs low down where carts and feet meet it, the paint rolled
    // a shade uneven board to board; the grid's ink painted on with a sign-writer's slight unevenness and worn where the
    // boards are knocked (chosen from photographs of studio cycloramas and crash-test walls)
    // (wy: 0 at the cove's foot, 1.88 at its top where the flat boards start, a second row of boards 2.44 m up)
    const topC = B.cove * Math.PI / 2, dh = min(abs(wy.sub(topC)), abs(wy.sub(topC + 2.44))), wh = fwidth(wy).mul(0.75).add(0.0022);
    const seam = max(line(wx, 1.22, 0.0022), smoothstep(wh, wh.mul(0.4), dh)).mul(smoothstep(-0.05, 0.1, wy));
    const board = mx_noise_float(vec3(wx.div(1.22).floor().mul(1.7), wy.div(2.44).floor().mul(2.3), 5.0)).mul(0.5).add(0.5);
    const kick = smoothstep(0.75, 0.0, wy).mul(mx_fractal_noise_float(vec3(wx.mul(2.2), wy.mul(9.0), 7.0), 3, 2.0, 0.55).mul(0.5).add(0.5)).mul(0.9);
    const scuff = smoothstep(0.62, 0.8, mx_fractal_noise_float(vec3(wx.mul(3.1), wy.mul(0.9), 11.0), 4, 2.1, 0.5).mul(0.5).add(0.5)).mul(smoothstep(2.4, 0.2, wy));
    const inkWear = smoothstep(0.25, 0.55, mx_fractal_noise_float(vec3(wx.mul(7.0), wy.mul(7.0), 3.0), 3, 2.2, 0.5).mul(0.5).add(0.5)).mul(0.45).add(0.55);
    const ink = max(max(minor.mul(0.18), major.mul(0.45)), metre.mul(0.75)).mul(on).mul(inkWear);
    const paintCol = vec3(0.066, 0.068, 0.072).mul(grime.mul(0.24).add(0.88)).mul(board.mul(0.12).add(0.94)).mul(float(1).sub(kick.mul(0.35))).mul(float(1).sub(scuff.mul(0.25))).mul(float(1).sub(seam.mul(0.45)));
    coveMat.colorNode = mix(paintCol, vec3(0.62, 0.62, 0.58), ink);
    coveMat.roughnessNode = float(0.86).add(seam.mul(0.08)).sub(scuff.mul(0.18)).sub(ink.mul(0.2));
    // photographed: a painted plaster wall's relief and sheen (1.6 m a tile): the board's paint is rolled on, not flat
    const Bm = maps.board;
    if (Bm?.ok) {
      const buv = vec2(wx, wy).div(1.6), bo = texture(Bm.orm, buv);
      const relief = clamp(luminance(texture(Bm.map, buv).rgb).mul(1.6).add(0.15), 0.75, 1.2);
      coveMat.colorNode = mix(paintCol.mul(relief), vec3(0.62, 0.62, 0.58), ink);
      coveMat.roughnessNode = bo.g.mul(0.3).add(0.58).add(seam.mul(0.08)).sub(scuff.mul(0.18)).sub(ink.mul(0.2));
      coveMat.normalNode = normalMap(texture(Bm.normalMap, buv), vec2(0.9));
    }
    // the light that falls on it from the cyc lights on the truss above (room.js hangs their bodies there): each an
    // asymmetric flood aimed down the wall, its pool brightest near the top and falling off down and sideways (the
    // inverse square and the cosine to the surface, analytic: the wall is the only thing they light, so they are not
    // scene lights each frame for every material). Unshadowed (the panels' stands stand well clear of the wall)
    const cyc = [];
    for (let x = B.min + 2; x <= B.max - 1.5; x += 4.2) cyc.push([x, 6.1, B.z + 1.5]);
    let wash = float(0);
    for (const [cx, cy, cz] of cyc) {
      const d = vec3(cx, cy, cz).sub(positionWorld), d2 = dot(d, d), l = d.div(d2.sqrt());
      const facing = dot(l, normalWorld).max(0), axis = dot(l.negate(), normalize(vec3(0, -1.0, -0.55)));
      wash = wash.add(facing.mul(smoothstep(0.55, 0.95, axis)).div(d2));
    }
    const washNode = wash.mul(cycI / Math.PI).mul(vec3(1.0, 0.93, 0.84));
    coveMat.emissiveNode = coveMat.colorNode.mul(washNode);
    coveMat.userData.washNode = washNode;
    coveMat.userData.cyc = cyc;
  }
  {
    // the cove's profile: up the wall at z = B.z, curving into the floor over B.cove; uv.y the distance along the surface
    // from the floor's far edge of the curve (so the grid's lines are evenly spaced over the bend)
    const segs = 18, rows = [], R = B.cove;
    rows.push([B.z + R + 0.8, 0, 0]);
    for (let i = 0; i <= segs; i++) { const a = (i / segs) * Math.PI / 2; rows.push([B.z + R - Math.sin(a) * R, R - Math.cos(a) * R, 0]); }
    rows.push([B.z, B.height, 0]);
    let s = 0; for (let i = 1; i < rows.length; i++) { s += Math.hypot(rows[i][0] - rows[i - 1][0], rows[i][1] - rows[i - 1][1]); rows[i][2] = s; }
    const off = rows[1][2];   // the grid's 0 at the foot of the curve
    const x0 = B.min, x1 = B.max, nx = 2, pos = [], uvs = [], idx = [];
    for (let r = 0; r < rows.length; r++) for (let k = 0; k < nx; k++) { const x = k ? x1 : x0; pos.push(x, rows[r][1], rows[r][0]); uvs.push(x, rows[r][2] - off); }
    for (let r = 0; r < rows.length - 1; r++) { const a = r * nx, b = a + nx; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals();
    const cove = new THREE.Mesh(g, coveMat); cove.receiveShadow = true; group.add(cove);
  }
  // the print's numbers and calibration targets: a canvas laid just in front of the wall
  {
    const W = Math.ceil(B.max - B.min), PX = 128, H = 4, cv = document.createElement('canvas');
    cv.width = W * PX; cv.height = H * PX;
    const c = cv.getContext('2d');
    c.clearRect(0, 0, cv.width, cv.height);
    c.fillStyle = 'rgba(226,226,214,0.82)'; c.font = `600 ${PX * 0.16}px ui-monospace, Menlo, monospace`; c.textBaseline = 'middle';
    for (let m = 0; m <= W; m++) {
      const x = m * PX, xm = Math.round(B.min + m);
      c.fillText(`${xm >= 0 ? '+' : ''}${xm}.0`, x + PX * 0.04, PX * 0.42);
      c.fillText(`${xm >= 0 ? '+' : ''}${xm}.0`, x + PX * 0.04, H * PX - PX * 0.3);
    }
    // quartered targets every 2 m at two heights (yellow and black, as on a crash-test board)
    const target = (x, y, r) => {
      c.fillStyle = '#0b0b0b'; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#e0b321';
      c.beginPath(); c.moveTo(x, y); c.arc(x, y, r * 0.92, 0, Math.PI / 2); c.closePath(); c.fill();
      c.beginPath(); c.moveTo(x, y); c.arc(x, y, r * 0.92, Math.PI, Math.PI * 1.5); c.closePath(); c.fill();
      c.strokeStyle = '#e0b321'; c.lineWidth = r * 0.06; c.beginPath(); c.arc(x, y, r * 0.98, 0, Math.PI * 2); c.stroke();
    };
    for (let m = 1; m < W; m += 2) { target(m * PX, PX * 0.9, PX * 0.13); target(m * PX, H * PX - PX * 0.85, PX * 0.13); }
    // a vertical height scale at each metre: ticks every 5 cm
    c.fillStyle = 'rgba(226,226,214,0.7)';
    for (let m = 0; m <= W; m += 2) for (let k = 0; k <= H * 10; k++) { const y = H * PX - (k / 10) * PX, len = k % 10 === 0 ? PX * 0.09 : k % 5 === 0 ? PX * 0.06 : PX * 0.03; c.fillRect(m * PX - 1, y - 1, len, 2); }
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const m = mat(new THREE.MeshStandardNodeMaterial({ transparent: true, roughness: 0.9, metalness: 0, depthWrite: false }));
    // painted, not printed: the paint a little thin and chipped in places, its sheen the paint's
    const chip = smoothstep(0.22, 0.5, mx_fractal_noise_float(vec3(positionWorld.x.mul(9.0), positionWorld.y.mul(9.0), 4.0), 3, 2.2, 0.5).mul(0.5).add(0.5));
    m.colorNode = texture(tex).rgb.mul(0.86); m.opacityNode = texture(tex).a.mul(chip.mul(0.35).add(0.65));
    m.roughnessNode = float(0.7);
    m.emissiveNode = m.colorNode.mul(coveMat.userData.washNode ?? float(0));
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(W, H), m);
    plane.position.set(B.min + W / 2, B.cove + H / 2 - 0.15, B.z + 0.004); plane.receiveShadow = true; plane.renderOrder = 1;
    group.add(plane);
  }

  // ---------------------------------------------------------------- steel: the rail, the stands, the cannon
  // photographed wear: Poly Haven's painted steel plate's roughness map (its scuffs, runs and polish) over the painted and
  // bare metal parts, in world space (triplanar), each part keeping its own colour and mean roughness
  const worn = (m, tile = 0.6, amount = 0.35) => {
    const Pm = maps.paint; if (!Pm?.ok) return m;
    const r = triplanarTexture(texture(Pm.orm), null, null, float(1 / tile), positionWorld, normalWorld).g;
    m.roughnessNode = clamp(float(m.roughness).add(r.sub(0.45).mul(amount)), 0.06, 1); return m;
  };
  const steel = worn(mat(new THREE.MeshStandardNodeMaterial({ metalness: 1, roughness: 0.32, color: 0x9aa0a6 })), 0.4, 0.25);
  const black = worn(mat(new THREE.MeshStandardNodeMaterial({ metalness: 0.3, roughness: 0.55, color: 0x15171a })));   // powder-coated
  const zinc = worn(mat(new THREE.MeshStandardNodeMaterial({ metalness: 1, roughness: 0.22, color: 0xc9ccd0 })), 0.3, 0.18);
  const rubber = mat(new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.85, color: 0x0c0c0c }));
  const tape = mat(new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.7 }));
  { const p = positionWorld; const stripe = step(0.5, fract(p.x.add(p.z).mul(12.5))); tape.colorNode = mix(vec3(0.02, 0.02, 0.02), vec3(0.85, 0.66, 0.08), stripe); }
  const paint = worn(mat(new THREE.MeshStandardNodeMaterial({ metalness: 0.2, roughness: 0.45, color: 0x8a1a12 })));   // the cannon's tank
  for (const m of [steel, black, zinc]) {
    // brushed: a faint streak along x in the roughness
    m.roughnessNode = float(m.roughness).add(mx_noise_float(vec3(positionLocal.x.mul(3), positionLocal.y.mul(300), positionLocal.z.mul(300))).mul(0.06));
  }
  // Daedala's wear (daedala/nodes/wear, as the props wear it): dust settled on what faces up, grime, smudges on the bright
  // metal, the roughness broken up, paint chipped on rounded edges (the boxes' edges are hard: no chips there), over each
  // material's own nodes; in the material's shader, no maps (?nowear: off)
  let wearSeed = 101;
  const weather = (m, o) => (withWear ? wear(m, { seed: wearSeed++, ...o }) : m);
  weather(steel, { kind: 'metal' }); weather(black, { kind: 'paint' }); weather(zinc, { kind: 'metal', space: 'object' });
  weather(paint, { kind: 'paint' }); weather(rubber, { kind: 'rubber' });
  // anodised aluminium extrusion (40 mm T-slot profile): a slot down the middle of every face, drawn from uvs laid across
  // the profile (tslotUv), satin silver with the slots dark
  const alu = mat(new THREE.MeshStandardNodeMaterial({ metalness: 0.85, roughness: 0.36, color: 0xb4b9bf }));
  {
    const across = abs(uv().x.sub(0.5)), slot = smoothstep(0.09, 0.06, across), lip = smoothstep(0.15, 0.11, across).sub(slot);
    alu.colorNode = mix(mix(vec3(0.38, 0.4, 0.43), vec3(0.5, 0.52, 0.55), lip), vec3(0.07, 0.07, 0.08), slot);
    alu.roughnessNode = mix(float(0.34), float(0.7), slot).add(mx_noise_float(vec3(uv().y.mul(900), uv().x.mul(3), 0)).mul(0.04));
  }
  weather(alu, { kind: 'metal', edgeRadius: 0.004, amount: { edge: 0.4, grime: 0.5, dust: 0.25, smudge: 0.35, breakup: 0.35 } });
  const anod = weather(mat(new THREE.MeshStandardNodeMaterial({ metalness: 0.7, roughness: 0.42, color: 0x1b1d21 })), { kind: 'anodised', edgeRadius: 0.005 });   // black anodised clamp blocks
  const knobRed = mat(new THREE.MeshStandardNodeMaterial({ metalness: 0.1, roughness: 0.5, color: 0xb3261e }));
  // a box's uvs across its longest axis's profile (u: across each face, v: along the length), for the slots
  const tslotUv = g => {
    g.computeBoundingBox(); const sz = new THREE.Vector3(); g.boundingBox.getSize(sz);
    const dims = [sz.x, sz.y, sz.z], L = dims.indexOf(Math.max(...dims)), P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
    for (let i = 0; i < P.count; i++) {
      const n = [Math.abs(N.getX(i)), Math.abs(N.getY(i)), Math.abs(N.getZ(i))], na = n.indexOf(Math.max(...n));
      const ax = [0, 1, 2].find(a => a !== na && a !== L) ?? (na === 0 ? 1 : 0), p = [P.getX(i), P.getY(i), P.getZ(i)];
      U.setXY(i, p[ax] / dims[ax] + 0.5, p[L] / dims[L] + 0.5);
    }
    return g;
  };
  const box = (w, h, d, m, x, y, z, parent = group) => { const g = new THREE.BoxGeometry(w, h, d); if (m === alu) tslotUv(g); const b = new THREE.Mesh(g, m); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; parent.add(b); return b; };
  const cyl = (r, h, m, parent = group, seg = 24) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), m); c.castShadow = c.receiveShadow = true; parent.add(c); return c; };

  // the rail: a low I-beam on the floor
  const R = S.rail, rl = R.to - R.from, rx = (R.from + R.to) / 2;
  box(rl, 0.012, R.width, steel, rx, 0.006, 0);
  box(rl, R.height - 0.024, 0.012, steel, rx, R.height / 2, 0);
  box(rl, 0.012, R.width, steel, rx, R.height - 0.006, 0);

  // stands
  const stands = new Map();
  const tube = 0.04;
  for (const st of lab.stations) {
    const g = new THREE.Group(); g.name = `stand:${st.id}`; group.add(g); stands.set(st.id, g);
    const c = st.centre, s = st.stand, T = st.target;
    // a floor tape mark across the rail at the station
    box(0.05, 0.002, 0.9, tape, c[0], 0.001, 0, g);
    const base = (x, z) => { box(0.3, 0.04, 0.04, alu, x, R.height + 0.02, z, g); box(0.04, 0.04, 0.3, alu, x, R.height + 0.02, z, g); box(0.06, 0.012, 0.06, anod, x, R.height + 0.046, z, g); };
    const upright = (x, z, top) => { const h = top - R.height; box(tube, h, tube, alu, x, R.height + h / 2, z, g); };
    // (PROPS's stands, web/src/props/stand.js: T-slot extrusion, brackets, clamp blocks, jaws, star knobs; withProps false,
    // ?noprops: the boxes below)
    if (s.kind !== 'floor' && withProps) {
      g.add(PROPS.stand.create(THREE, { station: st, rail: R, maps, probes }).group);
    } else if (s.kind === 'frame' || s.kind === 'beam') {
      const z0 = s.uprights[0][2], z1 = s.uprights[1][2];
      // feet: a crossbar on the rail, the uprights on its ends
      box(0.04, 0.04, z1 - z0 + 0.36, alu, c[0], R.height + 0.02, (z0 + z1) / 2, g);
      for (const zz of [z0, z1]) { box(0.36, 0.04, 0.04, alu, c[0], R.height + 0.02, zz, g); box(0.06, 0.05, 0.05, anod, c[0], R.height + 0.065, zz, g); }
      upright(c[0], z0, s.top); upright(c[0], z1, s.top);
      box(tube, tube, z1 - z0 + tube, alu, c[0], s.top - tube / 2, (z0 + z1) / 2, g);
      // corner gussets where the top bar meets the uprights
      for (const zz of [z0, z1]) box(0.044, 0.06, 0.06, anod, c[0], s.top - tube - 0.03, zz + (zz < 0 ? 0.04 : -0.04), g);
      // arms from the uprights to the clamps, and the clamps' jaws
      for (const k of s.clamps) {
        const zEdge = k.centre[2] < 0 ? z0 : z1;
        box(0.03, 0.03, Math.abs(k.centre[2] - zEdge) + 0.02, alu, c[0], k.centre[1], (k.centre[2] + zEdge) / 2, g);
        box(0.05, 0.05, 0.03, anod, c[0], k.centre[1], zEdge + (zEdge < 0 ? 0.035 : -0.035), g);   // the T-slot clamp on the upright
        box(0.012, k.size[1], k.size[2], anod, c[0] - T.size[0] / 2 - 0.007, k.centre[1], k.centre[2], g);
        box(0.012, k.size[1], k.size[2], anod, c[0] + T.size[0] / 2 + 0.007, k.centre[1], k.centre[2], g);
        box(0.006, k.size[1] * 0.8, k.size[2] * 0.8, rubber, c[0] - T.size[0] / 2 - 0.0005, k.centre[1], k.centre[2], g).scale.x = 0.2;
        // the knob
        const knob = cyl(0.013, 0.026, knobRed, g, 14); knob.rotation.z = Math.PI / 2; knob.position.set(c[0] + T.size[0] / 2 + 0.03, k.centre[1], k.centre[2]);
      }
    } else if (s.kind === 'post') {
      base(c[0], 0); upright(c[0], 0, s.top - 0.012);
      for (const k of s.clamps) {
        box(k.size[0] + 0.03, 0.012, k.size[2], anod, c[0], k.centre[1] - k.size[1] / 2 - 0.006, 0, g);
        box(0.01, k.size[1], k.size[2], anod, c[0] - T.size[0] / 2 - 0.006, k.centre[1], 0, g);
        box(0.01, k.size[1], k.size[2], anod, c[0] + T.size[0] / 2 + 0.006, k.centre[1], 0, g);
      }
    } else if (s.kind === 'table') {
      const top = s.top, [tw, td] = s.size;
      box(tw, 0.012, td, black, c[0], top - 0.006, 0, g);   // (painted: a bare steel top mirrors the key into the lens)
      for (const [dx, dz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) box(0.03, top - 0.012 - R.height, 0.03, alu, c[0] + dx * (tw / 2 - 0.03), (top - 0.012 + R.height) / 2, dz * (td / 2 - 0.03), g);
      for (const dz of [-1, 1]) box(tw - 0.03, 0.03, 0.03, alu, c[0], R.height + 0.06, dz * (td / 2 - 0.03), g);
      for (const dx of [-1, 1]) box(0.03, 0.03, td - 0.03, alu, c[0] + dx * (tw / 2 - 0.03), top - 0.03, 0, g);
    } else if (s.kind === 'vise') {
      const top = s.top, k = s.clamps[0];
      base(k.centre[0], 0); upright(k.centre[0], 0, top - 0.04);
      box(0.14, 0.04, 0.12, anod, k.centre[0], top - 0.02, 0, g);
      box(k.size[0], k.size[1], 0.018, zinc, k.centre[0], k.centre[1], -k.size[2] / 2 - 0.009, g);
      box(k.size[0], k.size[1], 0.018, zinc, k.centre[0], k.centre[1], k.size[2] / 2 + 0.009, g);
      const screw = cyl(0.008, 0.16, zinc, g, 10); screw.rotation.x = Math.PI / 2; screw.position.set(k.centre[0], k.centre[1], k.size[2] / 2 + 0.09);
    }
  }

  // ---------------------------------------------------------------- the air cannon
  const C = lab.cannon, cannon = new THREE.Group(); cannon.name = 'cannon'; group.add(cannon);
  // (PROPS's air cannon and its carriage, web/src/props/cannon.js; ?noprops: the boxes)
  if (withProps) cannon.add(PROPS.cannon.create(THREE, { cannon: C, rail: R, maps, probes }).group);
  else {
    const mz = C.muzzle, el = C.elevationDeg * Math.PI / 180, L = C.barrelLength;
    // the barrel: a tube along the aim, its muzzle at the muzzle
    const barrel = new THREE.Group(); barrel.position.set(...mz); barrel.rotation.z = el; cannon.add(barrel);
    const outer = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, L, 32, 1, true).rotateZ(Math.PI / 2), steel); outer.position.x = -L / 2; outer.castShadow = true; barrel.add(outer);
    const bore = new THREE.Mesh(new THREE.CylinderGeometry(C.bore / 2, C.bore / 2, L, 32, 1, true).rotateZ(Math.PI / 2), black); bore.material = rubber; bore.position.x = -L / 2; bore.scale.y = -1; barrel.add(bore);
    const lip = new THREE.Mesh(new THREE.RingGeometry(C.bore / 2, 0.038, 32).rotateY(Math.PI / 2), steel); lip.position.x = 0.0005; barrel.add(lip);
    for (const x of [-0.05, -0.62, -1.2]) { const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.05, 32).rotateZ(Math.PI / 2), black); collar.position.x = x; collar.castShadow = true; barrel.add(collar); }
    // breech, valve and tank
    const breech = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.16, 32).rotateZ(Math.PI / 2), black); breech.position.x = -L - 0.08; barrel.add(breech);
    const valve = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.12), zinc); valve.position.x = -L - 0.22; barrel.add(valve);
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.7, 40).rotateZ(Math.PI / 2), paint); tank.position.x = -L - 0.64; tank.castShadow = true; barrel.add(tank);
    for (const s of [-1, 1]) { const cap = new THREE.Mesh(new THREE.SphereGeometry(0.16, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), paint); cap.scale.y = 0.35; cap.rotation.z = s * -Math.PI / 2; cap.position.x = -L - 0.64 + s * 0.35; barrel.add(cap); }
    const gauge = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.02, 24), zinc); gauge.position.set(-L - 0.22, 0.09, 0); barrel.add(gauge);
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.034, 24).rotateX(-Math.PI / 2), mat(new THREE.MeshStandardNodeMaterial({ color: 0xe8e6dc, roughness: 0.4 }))); face.position.set(-L - 0.22, 0.101, 0); barrel.add(face);
    // the carriage: two A-frames to a base plate on the rail
    const yb = mz[1];
    for (const x of [-0.35, -1.45]) {
      const xx = x * Math.cos(el);
      for (const s of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.035, Math.hypot(yb - R.height, 0.32), 0.035), black);
        leg.position.set(xx, (yb + R.height) / 2 + x * Math.sin(el) / 2, s * 0.16); leg.rotation.x = s * Math.atan2(0.32, yb - R.height); leg.castShadow = true; cannon.add(leg);
      }
      const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.12), black); saddle.position.set(xx, yb + x * Math.sin(el) - 0.055, 0); cannon.add(saddle);
    }
    box(1.6, 0.016, 0.5, black, -0.9, R.height + 0.008, 0, cannon);
  }


  // ---------------------------------------------------------------- the shoot's hardware
  // backlights: a softbox panel behind every target (high-speed glass is filmed against light: the cracks, edges and
  // shards read dark and bright against it), on its own extrusion stand; a gradient, brightest a little above the
  // middle, falling off to its frame
  const panelMat = (strength, tint) => {
    const m = mat(new THREE.MeshBasicNodeMaterial({ fog: false, toneMapped: true }));
    // a graded softbox: brightest at one upper corner, falling across it to a third, so what is bright (cracks, edges
    // catching the key) reads against its dark side and what is dark against its bright side
    const q = uv().sub(vec2(0.5, 0.56)), r2 = q.x.mul(q.x).mul(1.2).add(q.y.mul(q.y).mul(1.6));
    const grad = smoothstep(-0.2, 1.15, uv().x.mul(0.65).add(uv().y.mul(0.55)));
    const fall = smoothstep(0.75, 0.05, r2.sqrt()).mul(0.25).add(0.75).mul(grad.mul(0.7).add(0.3)), edge = smoothstep(0.0, 0.03, uv().x).mul(smoothstep(1.0, 0.97, uv().x)).mul(smoothstep(0.0, 0.03, uv().y)).mul(smoothstep(1.0, 0.97, uv().y));
    m.colorNode = vec3(...tint).mul(float(strength)).mul(fall).mul(edge.mul(0.9).add(0.1));
    return m;
  };
  // each station's softbox: the glass's white (their cracks read against it), the others gelled and sized to their target,
  // so the row is not a row of identical panels: [width share, height (m), height offset (m), strength, gel]
  // (white: a softbox gelled part way from daylight toward the tungsten key, the key's colour to the power softWarm
  // (0.65), a little past the camera's white balance (0.45), so the panel behind the glass reads neutral grey-white
  // (measured a* 0.1, b* -0.9 on the annealed shot): the glass's backlight is the frame's white reference, as a cameraman
  // balancing a backlit pane would take it. Daylight white read pale blue. ?softwarm= to compare)
  const keyC = new THREE.Color(0xffd2a0), softWhite = [1, (keyC.g / keyC.r) ** softWarm, (keyC.b / keyC.r) ** softWarm];
  const GEL = { white: softWhite, amber: [1.0, 0.62, 0.3], cyan: [0.45, 0.85, 1.0], rose: [1.0, 0.5, 0.62], steel: [0.55, 0.7, 1.0], orange: [1.0, 0.45, 0.18], teal: [0.3, 0.9, 0.8] };
  const LOOK = { annealed: [1.0, 1.05, 0.0, 0.7, 'white'], tempered: [0.85, 1.2, 0.08, 0.66, 'white'], laminated: [1.0, 0.9, -0.05, 0.7, 'white'],
    plate: [0.75, 0.55, 0.05, 0.55, 'amber'], ice: [0.8, 0.75, -0.08, 0.6, 'cyan'], 'wood-side': [0.5, 1.1, 0.12, 0.5, 'white'], 'wood-end': [0.95, 0.45, -0.12, 0.5, 'amber'],
    sheet: [0.9, 0.85, 0.0, 0.55, 'steel'], brick: [0.8, 0.5, 0.1, 0.5, 'orange'], concrete: [0.7, 0.7, -0.05, 0.5, 'teal'] };
  const panelMats = new Map();
  const panelFor = (strength, gel) => { const k = `${strength}|${gel}`; if (!panelMats.has(k)) panelMats.set(k, panelMat(strength, GEL[gel] ?? GEL.white)); return panelMats.get(k); };
  const panels = [];
  for (let i = 0; i < lab.stations.length; i++) {
    const st = lab.stations[i];
    if (st.stand.kind === 'floor') continue;
    const prev = lab.stations[i - 1], next = lab.stations[i + 1], c = st.centre;
    const room = Math.min(prev ? c[0] - prev.centre[0] : 1.2, next ? next.centre[0] - c[0] : 1.2);
    const L = LOOK[st.id] ?? [0.8, 0.7, 0, 0.5, 'white'];
    const w = Math.max(0.3, (room - 0.14) * L[0]), h = L[1];
    const zP = -0.95 - (i % 3) * 0.12, yP = Math.max(c[1] + L[2], h / 2 + 0.25);
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(w, h), panelFor(L[3], L[4]));
    panel.position.set(c[0], yP, zP); group.add(panel); panels.push(panel);
    // its frame and stand
    box(w + 0.04, 0.03, 0.03, alu, c[0], yP + h / 2 + 0.015, zP - 0.02); box(w + 0.04, 0.03, 0.03, alu, c[0], yP - h / 2 - 0.015, zP - 0.02);
    box(0.03, h + 0.06, 0.03, alu, c[0] - w / 2 - 0.015, yP, zP - 0.02); box(0.03, h + 0.06, 0.03, alu, c[0] + w / 2 + 0.015, yP, zP - 0.02);
    box(w * 0.98, h * 0.98, 0.06, anod, c[0], yP, zP - 0.065);   // the softbox's housing
    box(0.04, yP - h / 2, 0.04, alu, c[0], (yP - h / 2) / 2, zP - 0.06); box(0.45, 0.03, 0.04, alu, c[0], 0.015, zP - 0.06); box(0.04, 0.03, 0.4, alu, c[0], 0.015, zP - 0.06);
  }

  // the hook's backlight: the opening films the first pane face-on from upstream (stage/director.js: 64 degrees round from
  // the camera side, 4 up), so its view through the pane runs on down the line and behind it; a softbox stands where that
  // view meets the space behind the stands, square to it, so the pane's cracks (mirrors that show what they face) read
  // dark against light, as high-speed glass is filmed
  {
    const imp = lab.stations[0].impact ?? lab.stations[0].centre, a = -64 * Math.PI / 180, e = 4 * Math.PI / 180;
    const d = [-Math.sin(a) * Math.cos(e), -Math.sin(e), -Math.cos(a) * Math.cos(e)];   // the view direction (eye to impact)
    const k = (-0.62 - imp[2]) / d[2], at = [imp[0] + d[0] * k, imp[1] + d[1] * k + 0.05, -0.62];
    const hookPanel = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.0), panelFor(0.7, 'white'));
    hookPanel.position.set(...at); hookPanel.lookAt(at[0] - d[0], at[1] - d[1], at[2] - d[2]); group.add(hookPanel); panels.push(hookPanel);
    const frame = new THREE.Group(); frame.position.copy(hookPanel.position); frame.quaternion.copy(hookPanel.quaternion); group.add(frame);
    for (const [w, h, x, y] of [[1.19, 0.03, 0, 0.515], [1.19, 0.03, 0, -0.515], [0.03, 1.06, -0.59, 0], [0.03, 1.06, 0.59, 0]]) box(w, h, 0.03, alu, x, y, -0.02, frame);
    box(1.12, 0.98, 0.05, anod, 0, 0, -0.06, frame);
    box(0.04, at[1] - 0.5, 0.04, alu, at[0], (at[1] - 0.5) / 2, at[2] - 0.05); box(0.4, 0.03, 0.04, alu, at[0], 0.015, at[2] - 0.05);
  }

  // the cannon's air: a braided hose from a regulator on a compressor cart to the tank, a valve and gauges
  {
    const hoseM = weather(mat(new THREE.MeshStandardNodeMaterial({ metalness: 0.1, roughness: 0.55, color: 0x1d3a6b })), { kind: 'rubber' });
    hoseM.colorNode = mix(vec3(0.06, 0.13, 0.28), vec3(0.11, 0.21, 0.4), step(0.5, fract(uv().x.mul(420)).add(fract(uv().y.mul(3)).mul(0)))) ;
    const mz = lab.cannon.muzzle, L = lab.cannon.barrelLength, tankX = -L - 0.64, cart = [tankX - 0.9, 0, 0.75];
    // the compressor cart: a tank on wheels, a motor block, a regulator with two gauges
    const paintB = weather(worn(mat(new THREE.MeshStandardNodeMaterial({ metalness: 0.25, roughness: 0.4, color: 0x2b4e8c }))), { kind: 'paint' });
    const ct = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.7, 32).rotateZ(Math.PI / 2), paintB); ct.position.set(cart[0], 0.28, cart[2]); ct.castShadow = true; group.add(ct);
    box(0.32, 0.22, 0.26, anod, cart[0] + 0.05, 0.56, cart[2]);
    for (const dx of [-0.28, 0.28]) for (const dz of [-0.14, 0.14]) { const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.04, 20).rotateX(Math.PI / 2), rubber); wh.position.set(cart[0] + dx, 0.06, cart[2] + dz * 1.6); group.add(wh); }
    const reg = [cart[0] - 0.2, 0.62, cart[2] - 0.15];
    box(0.06, 0.08, 0.06, zinc, ...reg);
    const gaugeFace = mat(new THREE.MeshStandardNodeMaterial({ color: 0xece9e0, roughness: 0.35 }));
    for (const dx of [-0.05, 0.05]) { const gg = cyl(0.03, 0.02, zinc, group, 20); gg.rotation.x = Math.PI / 2; gg.position.set(reg[0] + dx, reg[1] + 0.06, reg[2] - 0.035); const fc = new THREE.Mesh(new THREE.CircleGeometry(0.026, 20), gaugeFace); fc.position.set(reg[0] + dx, reg[1] + 0.06, reg[2] - 0.046); fc.rotation.y = Math.PI; group.add(fc); }
    // the hose: from the regulator, down to the floor, along it and up to the cannon's valve
    const valve = [-L - 0.22, mz[1] - 0.05, 0.07];
    const curve = new THREE.CatmullRomCurve3([reg, [reg[0] + 0.05, 0.25, reg[2] - 0.2], [reg[0] + 0.3, 0.02, 0.45], [valve[0] - 0.25, 0.02, 0.32], [valve[0] - 0.05, 0.4, 0.2], valve].map(p => new THREE.Vector3(...p)));
    const hose = new THREE.Mesh(new THREE.TubeGeometry(curve, 120, 0.012, 10, false), hoseM); hose.castShadow = true; group.add(hose);
    // a solenoid valve and its cable on the barrel
    box(0.07, 0.06, 0.08, anod, valve[0], valve[1] + 0.03, valve[2] - 0.02, cannon);
  }

  // the high-speed camera on its tripod, on the camera side, aimed at the first pane; a monitor cart beside it
  {
    const cam = new THREE.Group(); group.add(cam);
    const body = weather(worn(mat(new THREE.MeshStandardNodeMaterial({ metalness: 0.4, roughness: 0.5, color: 0x26282c })), 0.3), { kind: 'paint' });
    const lensGlass = mat(new THREE.MeshStandardNodeMaterial({ metalness: 1, roughness: 0.05, color: 0x223355 }));
    const at = new THREE.Vector3(-0.25, 1.3, 2.0), aim = new THREE.Vector3(...lab.stations[0].centre);
    // (PROPS's camera and tripod, web/src/props/camera.js; ?noprops: the boxes)
    if (withProps) cam.add(PROPS.camera.create(THREE, { at: at.toArray(), aim: aim.toArray(), maps, probes }).group);
    else {
      // tripod legs and the fluid head
      for (let k = 0; k < 3; k++) { const a = k * 2.094 + 0.5, foot = new THREE.Vector3(at.x + Math.cos(a) * 0.45, 0, at.z + Math.sin(a) * 0.45), top = new THREE.Vector3(at.x, at.y - 0.18, at.z), d = top.clone().sub(foot);
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, d.length(), 10), anod); leg.position.copy(foot.clone().add(top).multiplyScalar(0.5)); leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); leg.castShadow = true; cam.add(leg); }
      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.12, 20), anod); head.position.set(at.x, at.y - 0.14, at.z); cam.add(head);
      const rig = new THREE.Group(); rig.position.copy(at); rig.lookAt(aim); cam.add(rig);
      const bodyM = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.15, 0.24), body); bodyM.position.set(0, 0, -0.02); bodyM.castShadow = true; rig.add(bodyM);
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.18), anod); handle.position.set(0, 0.1, -0.02); rig.add(handle);
      const lensM = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.05, 0.22, 32).rotateX(Math.PI / 2), anod); lensM.position.set(0, 0, 0.2); lensM.castShadow = true; rig.add(lensM);
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.02, 32).rotateX(Math.PI / 2), knobRed); ring.position.set(0, 0, 0.27); rig.add(ring);
      const front = new THREE.Mesh(new THREE.CircleGeometry(0.045, 32), lensGlass); front.position.set(0, 0, 0.311); rig.add(front);
      const tally = new THREE.Mesh(new THREE.SphereGeometry(0.007, 10, 8), mat(new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(4, 0.2, 0.1) }))); tally.position.set(0.06, 0.06, 0.1); rig.add(tally);
    }
    // the monitor cart: an extrusion frame, a monitor showing the lab's own picture (a dark frame with a lit edge), a keyboard
    const mc = [at.x - 0.75, 0, at.z + 0.9];
    for (const dx of [-0.25, 0.25]) for (const dz of [-0.2, 0.2]) box(0.03, 0.9, 0.03, alu, mc[0] + dx, 0.45, mc[2] + dz);
    box(0.56, 0.02, 0.46, anod, mc[0], 0.9, mc[2]); box(0.56, 0.02, 0.46, anod, mc[0], 0.25, mc[2]);
    const screen = mat(new THREE.MeshBasicNodeMaterial());
    { const q = uv(); screen.colorNode = mix(vec3(0.02, 0.03, 0.04), vec3(0.25, 0.5, 0.75), smoothstep(0.35, 0.9, q.y).mul(0.4)).add(vec3(0.8, 0.85, 0.9).mul(step(0.47, q.x).mul(step(q.x, 0.53)).mul(0.25))); }
    const mon = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.28), screen); mon.position.set(mc[0], 1.12, mc[2] - 0.06); mon.rotation.y = Math.PI + 0.35; group.add(mon);
    box(0.5, 0.32, 0.03, anod, mc[0] + Math.sin(0.35) * 0.02, 1.12, mc[2] - 0.04).rotation.y = 0.35;
    box(0.3, 0.015, 0.1, anod, mc[0], 0.915, mc[2] + 0.08);
  }

  // the operator's place behind a polycarbonate safety shield, beside the cannon; the firing box on a small table
  {
    const shieldM = mat(new THREE.MeshPhysicalNodeMaterial({ transparent: true, opacity: 0.16, roughness: 0.08, metalness: 0, color: 0xd8e6f0, depthWrite: false, side: THREE.DoubleSide }));
    const sx = -1.2, sz = 1.25, sw = 1.4, sh = 1.7;
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), shieldM); sheet.position.set(sx, sh / 2 + 0.08, sz); sheet.rotation.y = 0.0; sheet.renderOrder = 6; group.add(sheet);
    box(sw + 0.04, 0.04, 0.04, alu, sx, sh + 0.1, sz); box(sw + 0.04, 0.04, 0.04, alu, sx, 0.08, sz);
    for (const dx of [-sw / 2, sw / 2]) { box(0.04, sh + 0.08, 0.04, alu, sx + dx, sh / 2 + 0.08, sz); box(0.04, 0.03, 0.5, alu, sx + dx, 0.015, sz); }
    // a warning stripe across its foot
    box(sw, 0.06, 0.006, tape, sx, 0.13, sz + 0.025);
    const tb = [sx, 0, sz + 0.75];
    box(0.6, 0.02, 0.4, anod, tb[0], 0.75, tb[2]);
    for (const dx of [-0.27, 0.27]) for (const dz of [-0.17, 0.17]) box(0.03, 0.74, 0.03, alu, tb[0] + dx, 0.37, tb[2] + dz);
    box(0.22, 0.08, 0.16, mat(new THREE.MeshStandardNodeMaterial({ color: 0xc9a227, roughness: 0.5 })), tb[0], 0.8, tb[2]);   // the firing box
    const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.02, 20), mat(new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(3, 0.15, 0.1) }))); btn.position.set(tb[0] + 0.04, 0.85, tb[2]); group.add(btn);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.02, 14), mat(new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(0.2, 2.5, 0.4) }))); arm.position.set(tb[0] - 0.05, 0.85, tb[2]); group.add(arm);
  }

  // cables on the floor (the lights' and the camera's, to a distribution box), a ramp where they cross the walkway, and
  // the firing line's hazard tape either side of the rail
  {
    const cableM = rubber, dist = [lab.stations[0].centre[0] - 1.5, 0, 3.6];
    box(0.35, 0.3, 0.2, anod, dist[0], 0.15, dist[2]);
    const lay = (pts, r = 0.009) => { const cv = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(p[0], r, p[1]))); const m = new THREE.Mesh(new THREE.TubeGeometry(cv, Math.max(20, pts.length * 12), r, 6, false), cableM); m.receiveShadow = true; group.add(m); };
    const span = lab.stations[lab.stations.length - 1].centre[0];
    lay([[dist[0], dist[2]], [dist[0] + 0.6, dist[2] - 0.5], [-0.25, 2.1]]);                                                     // to the camera
    lay([[dist[0] + 0.1, dist[2]], [dist[0] - 1.2, 3.0], [lab.stations[0].centre[0] - 3.4, 6.6]]);                                                      // to the key
    lay([[dist[0] - 0.1, dist[2]], [dist[0] - 1.8, 2.0], [-4.5, -1.5], [lab.stations[0].centre[0], -2.6], [span * 0.5, -2.55], [span, -2.6]], 0.011);  // round behind to the rims and the panels
    for (let i = 0; i < lab.stations.length; i++) { const x = lab.stations[i].centre[0]; lay([[x + 0.1, -2.58], [x + 0.05, -1.6], [x, -1.0]], 0.007); }
    // a cable ramp across the walkway in front of the camera side
    const rampM = mat(new THREE.MeshStandardNodeMaterial({ roughness: 0.7 })); rampM.colorNode = mix(vec3(0.03), vec3(0.85, 0.66, 0.08), step(0.5, fract(positionWorld.x.mul(5.0))));
    box(1.2, 0.035, 0.16, rampM, dist[0] + 1.2, 0.0175, dist[2] - 0.35);
    // hazard tape along the firing line, 60 cm either side of the rail, and a T-mark for the camera
    const len = span + 3.5;
    for (const z of [-0.62, 0.62]) box(len, 0.002, 0.05, tape, (span + 3.5) / 2 - 2.6, 0.001, z);
    box(0.3, 0.002, 0.04, tape, -0.25, 0.001, 2.0); box(0.04, 0.002, 0.3, tape, -0.25, 0.001, 2.13);
  }

  // ---------------------------------------------------------------- lights: a hard key, two rims, a little fill
  const mid = lab.stations[Math.floor(lab.stations.length / 2)].centre, first = lab.stations[0].centre, lastS = lab.stations[lab.stations.length - 1].centre;
  const span = lastS[0] - first[0];
  const key = new THREE.SpotLight(0xffd2a0, 340, 0, 0.5, 0.22, 2);   // warm (a tungsten key, about 3,200 K)
  key.position.set(first[0] - 3.5, 6.2, 7.0); key.target.position.set(mid[0], 1.0, 0);
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0002; key.shadow.normalBias = 0.02; key.shadow.camera.near = 2; key.shadow.camera.far = 20;
  // (a 5K fresnel's lens is about 25 cm across, 9 m off: a shadow 1 m from what casts it has a penumbra of about 3 cm.
  // The filter's disc, 2.5 texels of the 2,048 map (about 5 mm each on the line), softens every edge by about that much at
  // no cost: the same five taps as at 1)
  key.shadow.radius = shadowRadius;
  scene.add(key, key.target);
  // the rims: each set by its ratio to the key where it points, as a gaffer sets a backlight against the key at each
  // position (rimRatio, 0.6: the key leads and the rims edge the subject; at a flat 95 cd they reached three times the key
  // at the line's far end, where the key has fallen off, and backlit dust glowed blue-white like steam); a paler gel
  // (about a quarter blue: rimGel)
  const keyAt = p => { const d = p.clone().sub(key.position), r2 = d.lengthSq(), axis = key.target.position.clone().sub(key.position).normalize();
    const c = d.normalize().dot(axis); return key.intensity * THREE.MathUtils.smoothstep(c, Math.cos(key.angle), Math.cos(key.angle * (1 - key.penumbra))) / r2; };
  const rims = [];
  for (const fx of [0.18, 0.62, 0.98]) {
    const r = new THREE.SpotLight(rimGel, 1, 0, 0.42, 0.4, 2);
    r.position.set(first[0] + span * fx, 4.2, B.z + 0.5); r.target.position.set(first[0] + span * fx + 0.6, 1.0, 0.25);
    r.intensity = rimRatio * keyAt(r.target.position) * r.position.distanceToSquared(r.target.position);
    scene.add(r, r.target); rims.push(r);
  }
  // the set pieces' areas: a spot over the press bay, the beam and the bottle's press (low: the bottle's drip tray is black
  // rubber), one over the wreck, and one raking
  // across the racking wall from its right, low, so its courses and joints show in relief (a wall lit square on reads as a
  // flat orange card); no shadows
  const setSpots = [];
  for (const [at, to, w, cone] of [[[-6.0, 4.8, 3.6], [-5.2, 0.8, 1.2], 40, 0.6], [[11.2, 5.6, 5.0], [13.2, 1.0, 0.6], 110, 0.62], [[-5.2, 2.4, -0.45], [-8.4, 0.62, -1.3], 26, 0.42]]) {
    const l = new THREE.SpotLight(0xffd7a8, w, 0, cone, 0.45, 2); l.position.set(...at); l.target.position.set(...to); scene.add(l, l.target); setSpots.push(l);
  }
  const fill = new THREE.HemisphereLight(0x7f93b8, 0x1a1612, 0.1); scene.add(fill);
  // a large soft box over the line (an area light, 5 x 1.1 m, tilted toward the targets): its long highlight runs across
  // the glass, the steel and the polished floor (area lights' specular from linearly transformed cosines, Heitz et al.
  // 2016), its face a lit card above the frame of most shots
  THREE.RectAreaLightNode.setLTC(RectAreaLightTexturesLib.init());
  const top = new THREE.RectAreaLight(0xfff1de, 5, 5.0, 1.1);
  top.position.set(mid[0], 3.7, 1.6); top.lookAt(mid[0], 0.9, -0.2); scene.add(top);
  {
    const card = new THREE.Mesh(new THREE.PlaneGeometry(5.0, 1.1), mat(new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(1.0, 0.95, 0.87).multiplyScalar(2.6), side: THREE.DoubleSide })));
    card.position.copy(top.position); card.quaternion.copy(top.quaternion); group.add(card);
    const rim = new THREE.Mesh(new THREE.BoxGeometry(5.12, 1.22, 0.08), black); rim.position.copy(top.position); rim.quaternion.copy(top.quaternion); rim.translateZ(-0.05); group.add(rim);
  }
  // a soft bounce from the front, low (a white card under the camera)
  const card = new THREE.DirectionalLight(0xffffff, 0.18); card.position.set(mid[0], 0.6, 8); card.target.position.set(mid[0], 1, 0); scene.add(card, card.target);
  // the fixtures in shot (stage/fixtures.js; PROPS' bodies replace these stand-ins): the key a 5K fresnel hung from the
  // front truss, the rims LED panels on stands behind the line, the set pieces' spots small fresnels (two hung, the
  // racking's raking light on a stand), the soft box over the line four LED panels in a frame on drop cables; every face
  // emissive, so the chrome and the probes see them
  // (withRoom false, ?noroom: none of the hall, the fixtures or the soft box's frame, to measure what they cost)
  const room = withRoom ? buildRoom(THREE, group, lab, { mat, worn, weather, black }) : null;
  if (withRoom) {
    // (PROPS's bodies, web/src/props/fixtures.js; ?noprops: the stand-ins)
    const fx = withProps ? propFixtures(THREE, { mat, maps, probes }) : createFixtures(THREE, { mat, body: black, black: rubber });
    group.add(fx.fresnel(key, { size: 0.46, faceGlow: 30, hang: 6.65 }));
    for (const r of rims) group.add(fx.panel(r, { w: 0.62, h: 0.32, faceGlow: 9, tint: [0.86, 0.91, 1.0], stand: true }));
    group.add(fx.fresnel(setSpots[0], { size: 0.3, faceGlow: 24, hang: 5.45 }));
    group.add(fx.fresnel(setSpots[1], { size: 0.34, faceGlow: 24, hang: 8.6 }));
    group.add(fx.fresnel(setSpots[2], { size: 0.24, faceGlow: 20, stand: true }));
  }
  if (withRoom) {
    // the soft box's frame: four panels' housings behind the card, a frame round them, cables up to the line truss
    const frame = new THREE.Group(); frame.position.copy(top.position); frame.quaternion.copy(top.quaternion); group.add(frame);
    for (const xx of [-1.25 * 1.5, -1.25 * 0.5, 1.25 * 0.5, 1.25 * 1.5]) box(1.2, 1.06, 0.06, rubber, xx, 0, -0.05, frame);
    box(5.1, 0.03, 0.03, black, 0, 0.57, -0.085, frame); box(5.1, 0.03, 0.03, black, 0, -0.57, -0.085, frame);
    const corners = [[-2.5, 0.55], [2.5, 0.55], [-2.5, -0.55], [2.5, -0.55]].map(([x, y]) => new THREE.Vector3(x, y, -0.06).applyMatrix4(frame.matrixWorld.compose(top.position, top.quaternion, new THREE.Vector3(1, 1, 1))));
    for (const c of corners) { const len = 6.35 - c.y; if (len > 0.05) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, len, 6), zinc); w.position.set(c.x, c.y + len / 2, c.z); group.add(w); } }
  }

  // ---------------------------------------------------------------- the set pieces' hardware (BONDS's stations off the line)
  const moving = new Map();
  {
    const machine = weather(worn(mat(new THREE.MeshStandardNodeMaterial({ metalness: 0.35, roughness: 0.45, color: 0x2c4a66 }))), { kind: 'paint' });   // a press's painted frame
    const yellow = weather(worn(mat(new THREE.MeshStandardNodeMaterial({ metalness: 0.3, roughness: 0.5, color: 0xc9a227 }))), { kind: 'paint' });      // the gantry
    for (const st of sets) {
      const c = st.centre, k = st.set.kind;
      if (k === 'press' && withProps) {
        // PROPS's bench press (web/src/props/press.js): its platen, load cell and ram move with the run
        const P = PROPS.press.create(THREE, { station: st, maps, probes }); group.add(P.group); moving.set(st.id, { kind: 'press', put: P.put });
      } else if (k === 'press') {
        // an H-frame press: a plinth to the bed, two columns, the crown with its cylinder; the platen and the ram's rod
        // move with the run (main.js sets them from inst.press.platenY)
        const bed = Math.max(st.set.bed, 0.16), top = c[1] + st.set.opening + 0.12, colX = bed / 2 + 0.09;
        box(bed + 0.24, c[1] - 0.04, bed + 0.14, machine, c[0], (c[1] - 0.04) / 2, c[2]);
        box(bed + 0.02, 0.04, bed + 0.02, steel, c[0], c[1] - 0.02, c[2]);
        for (const dx of [-colX, colX]) box(0.07, top + 0.2, 0.09, machine, c[0] + dx, (top + 0.2) / 2, c[2]);
        box(2 * colX + 0.16, 0.2, bed + 0.12, machine, c[0], top + 0.1, c[2]);
        const cyl1 = cyl(0.075, 0.24, zinc, group, 28); cyl1.position.set(c[0], top + 0.28, c[2]);
        const gauge = cyl(0.04, 0.025, zinc, group, 20); gauge.rotation.x = Math.PI / 2; gauge.position.set(c[0] + colX + 0.04, top - 0.12, c[2] + 0.06);
        const platen = new THREE.Mesh(new THREE.BoxGeometry(bed, 0.035, bed), steel); platen.castShadow = platen.receiveShadow = true; platen.userData.moving = true; group.add(platen);
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1, 20), zinc); rod.castShadow = true; rod.userData.moving = true; group.add(rod);
        const put = y => { platen.position.set(c[0], y + 0.0175, c[2]); const len = Math.max(top - (y + 0.035), 0.01); rod.scale.set(1, len, 1); rod.position.set(c[0], y + 0.035 + len / 2, c[2]); };
        put(c[1] + st.set.platenFrom);
        moving.set(st.id, { kind: 'press', put });
      } else if (k === 'racking' && withProps) {
        // PROPS's reaction frame (web/src/props/racking.js)
        group.add(PROPS.racking.create(THREE, { station: st, maps, probes }).group);
      } else if (k === 'racking') {
        // a reaction frame: two columns either end, the ram's cylinder on the left one at the top beam's height
        const [w, h] = st.set.size, oh = st.set.overall, xl = c[0] - w / 2 - 0.42, xr = c[0] + w / 2 + 0.42;
        box(w + 1.2, 0.04, 0.7, machine, c[0], 0.02, c[2]);
        for (const x of [xl, xr]) { box(0.16, oh + 0.35, 0.16, machine, x, (oh + 0.35) / 2, c[2]); box(0.4, 0.03, 0.4, steel, x, 0.055, c[2]); }
        box(xr - xl + 0.16, 0.14, 0.16, machine, c[0], oh + 0.42, c[2]);
        const ram = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.34, 28).rotateZ(Math.PI / 2), zinc); ram.position.set(xl + 0.25, oh - 0.075, c[2]); ram.castShadow = true; group.add(ram);
        void h;
      } else if (k === 'beam') {
        // a drop tower: two guide columns behind the beam (clear of the camera's view of the blow), a crown reaching over
        // the beam's middle, a base plate under it
        box(1.25, 0.03, 0.45, steel, c[0], 0.015, c[2]);
        for (const dx of [-0.14, 0.14]) box(0.05, 2.3, 0.05, alu, c[0] + dx, 1.15, c[2] - 0.24);
        box(0.36, 0.08, 0.32, machine, c[0], 2.34, c[2] - 0.12);
      } else if (k === 'bottle') {
        // GLASS's module draws the bottle's press; behind it, a soft box on two stands, as behind the panes: clear water and
        // glass read only against light (they refract and edge-light what is behind them)
        const pz = c[2] - 1.05, py = c[1] + 0.38, pw = 1.2, ph = 0.85;
        const bp = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), panelFor(0.8, 'white')); bp.position.set(c[0], py, pz); group.add(bp); panels.push(bp);
        box(pw + 0.06, ph + 0.06, 0.04, black, c[0], py, pz - 0.03);
        for (const dx of [-pw / 2 - 0.05, pw / 2 + 0.05]) { box(0.03, py + ph / 2, 0.03, alu, c[0] + dx, (py + ph / 2) / 2, pz - 0.05); box(0.4, 0.025, 0.04, alu, c[0] + dx, 0.0125, pz - 0.05); }
      } else if (k === 'tear' && withProps) {
        // the props' fixture (web/src/props/tearframe.js): the frame's bars where these were, its thumb screws, the post
        // and its foot
        group.add(PROPS.tearFrame.create(THREE, { station: st, maps, probes }).group);
      } else if (k === 'tear') {
        // a square frame in the plane x = centre[0] (the sheet held at its edge), on a post
        const a = st.set.size, f = 0.035, y = c[1], z = c[2];
        box(0.03, f, a + 2 * f, alu, c[0], y + a / 2 + f / 2, z); box(0.03, f, a + 2 * f, alu, c[0], y - a / 2 - f / 2, z);
        box(0.03, a, f, alu, c[0], y, z - a / 2 - f / 2); box(0.03, a, f, alu, c[0], y, z + a / 2 + f / 2);
        box(0.04, y - a / 2 - f, 0.04, alu, c[0], (y - a / 2 - f) / 2, z); box(0.36, 0.03, 0.04, alu, c[0], 0.015, z); box(0.04, 0.03, 0.36, alu, c[0], 0.015, z);
      } else if (k === 'wreck' && withProps) {
        // PROPS's gantry (web/src/props/wreck.js): the portal, its back stays, the beam and the pivot's clevis
        group.add(PROPS.wreck.create(THREE, { station: st, maps, probes }).group);
      } else if (k === 'wreck') {
        // the gantry the ball hangs from: two posts beyond the wall's ends and a beam over its line's pivot
        const pv = st.set.pivot, half = st.set.size[0] / 2 + 0.55;
        for (const dx of [-half, half]) { box(0.2, pv[1] + 0.25, 0.2, yellow, c[0] + dx, (pv[1] + 0.25) / 2, pv[2]); box(0.6, 0.05, 0.6, steel, c[0] + dx, 0.025, pv[2]); }
        box(2 * half + 0.2, 0.22, 0.22, yellow, c[0], pv[1] + 0.2, pv[2]);
        box(0.16, 0.1, 0.16, steel, c[0], pv[1] + 0.04, pv[2]);
      }
    }
  }

  // the set never moves: its hundreds of small meshes merged into one per material (a draw and a set of uniforms each,
  // not hundreds: the frame's CPU work is mostly per object)
  group.updateMatrixWorld(true);
  const byMat = new Map(), drop = [];
  // (indexed and unindexed geometry merged apart: extrusions, the props' T-slot profiles among them, come unindexed, and
  // mergeGeometries takes one kind at a time; a mesh with children stays, its children merged)
  group.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o === floor || o.userData.moving || o.material.transparent || o.material.isMeshBasicNodeMaterial || o.parent?.isScene) return;
    if (o.children.length || Array.isArray(o.material)) return;
    let movingUp = false; for (let q = o.parent; q && q !== group; q = q.parent) if (q.userData.moving) movingUp = true;
    if (movingUp) return;
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv || !g.attributes.normal) return;
    // (and what casts into the key's shadow apart from what does not: a mesh's own castShadow, and none for a part under
    // shadowMin across, 4 cm: its shadow is a few texels of the 2,048 map's 5 mm, blurred over 2.5 by the filter, and
    // every triangle a caster has is drawn twice)
    g.computeBoundingSphere();
    const cast = o.castShadow && g.boundingSphere.radius * 2 >= shadowMin;
    const key = `${o.material.uuid}:${g.index ? 'i' : 'n'}:${cast ? 's' : '-'}`;
    let a = byMat.get(key); if (!a) byMat.set(key, a = { m: o.material, list: [], cast }); a.list.push(g); drop.push(o);
  });
  for (const o of drop) o.removeFromParent();
  let merged = 0;
  for (const { m, list, cast } of byMat.values()) { const g = mergeGeometries(list, false); if (!g) continue; const mesh = new THREE.Mesh(g, m); mesh.castShadow = cast; mesh.receiveShadow = true; group.add(mesh); merged += list.length; }
  // the exposure, metered as a light meter would: the key's illuminance on a card facing it at the line's middle
  // (E = I / d^2, lux), and the exposure that puts an 18 % grey card under it at scene-linear 0.18 (its radiance
  // 0.18 E / pi times the exposure): exposure = pi / E
  const meterAt = new THREE.Vector3(mid[0], 1.0, 0), lux = key.intensity / key.position.distanceToSquared(meterAt);
  const meter = { lux: +lux.toFixed(3), exposure: +(Math.PI / lux).toFixed(3) };
  return { group, materials, meter, floorOpen, lights: { key, rims, fill, card, top, setSpots }, spots: [key, ...rims, ...setSpots], room, standOf: id => stands.get(id), cannon, floor, panels, merged, meshes: byMat.size, moving };
}
