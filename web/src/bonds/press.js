// The Press's metal (item 9b, README "The contract"): an aluminium drinks can crushed axially and a steel panel crushed
// edgewise until it creases, each baked by press travel (tools/bonds/bake-can.mjs, bake-press-panel.mjs: Daedala's thin
// shell, quasi-static) and played back at the press's speed. The item stands on the press's bed at the station's centre
// (station.centre: the bed's top, the item's foot on it). For the gauge and the press's own model, the instance has
//   press: { speed (m/s: the platen's speed as played, PRESS_SPEED unless the station gives press.speed), travel(t) (m),
//            force(t) (N: the solver's load on the platen), platenY(t) (world y of the platen's face), height (the item's,
//            m), maxForce (N, over the run), peak: { force, travel, t } (the collapse), source (what checks the peak) }
// A bake may give an approach (meta.approach, m): the platen starts that far above the item and the load begins at contact.
// Baked only (a live press is the same quasi-static run; scrub it instead).
import { metal, studioEnv, warmStudio } from './look.js';
import { bondsTextures, rolledSteel, brushedAluminium } from './textures.js';
import { canPrint } from './can-print.js';
let printTexture = null;
const PRESS_SPEED = 0.01;   // m/s: a hydraulic press's ram, chosen (a shop press closes at about 5-20 mm/s)

export const PRESS_SOLVER = 'Thin shell: membranes and hinges that yield and harden (von Mises), folds pressing on each other (daedala/solvers/shell)';

// a can's look: its printed band (can-print.js) under a clear varnish, wrapped by each point's first place (the front
// panel to the camera), the bare brushed aluminium above and below it, the necks' taper drawn by tilting the normals
// (the shell is a plain tube: the necks' shape is not in the solver); ink on a white basecoat, a little metallic
function printedCan(THREE, TSL, m, T, { centre, height, front }) {
  const { attribute, vec2, vec3, float, mix, texture, clamp, smoothstep, fract, atan, normalize, uniform } = TSL;
  const rest = attribute('rest', 'vec3'), c = uniform(new THREE.Vector3(...centre)), rl = rest.sub(c);
  const v = rl.y.div(height), th = atan(rl.z, rl.x), u = fract(float(0.25).sub(th.sub(front).div(Math.PI * 2)));
  const band = smoothstep(0.112, 0.12, v).mul(float(1).sub(smoothstep(0.88, 0.888, v)));
  const print = T.print ? texture(T.print, vec2(u, clamp(v.sub(0.12).div(0.76), 0, 1))).rgb : vec3(0.62, 0.05, 0.07);
  const s = T.steel ? texture(T.steel.orm, vec2(rl.x.add(rl.z).mul(45), rl.y.mul(1.5))).g : float(0.5), streak = clamp(s.mul(1.6), 0, 1);
  m.colorNode = mix(vec3(0.86, 0.88, 0.9).mul(mix(float(0.94), float(1.04), streak)), print, band);
  m.metalnessNode = mix(float(1), float(0.18), band);
  m.roughnessNode = mix(mix(float(0.28), float(0.42), streak), float(0.3), band);
  m.clearcoatNode = band; m.clearcoatRoughnessNode = float(0.05);
  // (the necks: the wall turns in over the top and bottom tenth, so its normal tilts up there, down at the foot)
  const tilt = smoothstep(0.9, 1.0, v).mul(1.1).sub(smoothstep(0.1, 0.0, v).mul(0.9));
  m.normalNode = TSL.transformNormalToView(normalize(TSL.normalLocal.add(vec3(0, 1, 0).mul(tilt))));
  m.envMapIntensity = 0.45;
  return m;
}

// a panel's look: white appliance enamel on the steel, cracking along a crease once the bend strains it past what the
// film takes and flaking off where it strains further, the bare steel showing (rolledSteel) with the paint's broken edge
// pale round each flake. Each point's onset (attributes crack and flake: the travel, m, at which its curvature first passed
// the film's limits; panelCrease below) against the press's travel now (uniform at). The cracks run along the crease (the
// film is pulled across it): cell edges of a noise stretched along the panel's width. Colours chosen
function paintedPanel(THREE, TSL, m, T, at, axes) {
  const { attribute, vec2, vec3, float, mix, smoothstep, clamp, step, max } = TSL, one = float(1), rest = attribute('rest', 'vec3'), k = 'xyz';
  // (u along the crease: the panel's horizontal axis; v up the panel, across it)
  const u = rest[k[axes.find(a => a !== 1) ?? 0]], v = rest.y;
  // (how far past each onset the press has gone, its edge ragged: the cracks widen and multiply towards the crease's middle)
  const past = x => at.sub(attribute(x, 'float')).sub(TSL.mx_noise_float(vec3(u.mul(120), v.mul(120), 2.1)).mul(0.0012));
  const cr = smoothstep(float(0), float(0.001), past('crack')), fl = smoothstep(float(0), float(0.001), past('flake'));
  const width = smoothstep(float(0), float(0.012), past('crack')).mul(0.06).add(0.015);
  // (each line's edge smoothed over the pixel's own footprint, fwidth, and a line thinner than a pixel faded by its share
  // of it rather than flickering on and off as the panel moves: the distance f rises both sides of a line, so the line
  // is 2 hi / fwidth(f) pixels wide)
  const line = (f, lo, hi) => { const aa = TSL.fwidth(f).max(1e-5); return one.sub(smoothstep(lo.sub(aa.mul(0.5)), hi.add(aa.mul(0.5)), f)).mul(clamp(hi.mul(2).div(aa), 0, 1)); };
  const w = TSL.mx_worley_noise_vec2(vec3(u.mul(90), v.mul(420), 0)), lines = line(w.y.sub(w.x), width.mul(0.4), width);
  const w2 = TSL.mx_worley_noise_vec2(vec3(u.mul(260), v.mul(900), 3.7)), fine = line(w2.y.sub(w2.x), float(0.02), float(0.07));
  const crack = max(lines, fine.mul(fl)).mul(cr);
  const q = TSL.mx_noise_float(vec3(u.mul(320), v.mul(520), 1.3)).mul(0.6).add(TSL.mx_noise_float(vec3(u.mul(90), v.mul(160), 7.1)).mul(0.4));
  const qa = TSL.fwidth(q).max(1e-5), flake = smoothstep(qa.add(0.05).negate(), qa.add(0.05), q.sub(0.02)).mul(fl);
  const lip = smoothstep(qa.add(0.1).negate(), qa.sub(0.03), q.sub(0.02)).mul(one.sub(flake)).mul(fl);
  const steel = T.steel ? rolledSteel(TSL, { }, T.steel, axes, { scale: 4 }) : null;
  const bareC = steel?.colorNode ?? vec3(0.6, 0.615, 0.64), bareR = steel?.roughnessNode ?? float(0.45);
  // (the enamel: sRGB 226 222 212, semi-gloss; its crack lines the dark of the gap; a flake's lip the film's pale edge)
  const enamel = vec3(0.76, 0.73, 0.66).mul(TSL.mx_noise_float(vec3(u.mul(30), v.mul(30), 0)).mul(0.02).add(1));
  const paintC = mix(mix(enamel, vec3(0.86, 0.85, 0.82), lip), vec3(0.08, 0.075, 0.07), crack);
  m.colorNode = mix(paintC, bareC, flake);
  m.metalnessNode = mix(float(0), float(0.85), flake);
  m.roughnessNode = mix(mix(float(0.32), float(0.6), max(crack, cr.mul(0.3))), bareR, flake);
  m.envMapIntensity = 0.45;
  return m;
}
// the curvature each point reaches as the panel is crushed (the largest bend angle across its edges over the distance
// between the two triangles' middles), and the travel at which it first passes the film's limits: an enamel's surface
// strain is half the sheet's thickness times the curvature; aged enamel cracks at about 1.6 % and flakes at 2.6 %
// (chosen: brittle alkyd and polyester films break between 1 and 5 %); for 0.8 mm steel, 40 and 65 per metre
export function panelCrease(Q, tris, n, frames, box, travel, thickness = 0.0008, crackAt = 0.016, flakeAt = 0.026) {
  const E = new Map();
  for (let t = 0; t < tris.length / 3; t++) for (let e = 0; e < 3; e++) { const a = tris[t * 3 + e], b = tris[t * 3 + (e + 1) % 3], key = a < b ? a * n + b : b * n + a; const v = E.get(key); if (v) v.push(t); else E.set(key, [t]); }
  const inner = []; for (const [key, v] of E) if (v.length === 2) inner.push(Math.floor(key / n), key % n, v[0], v[1]);
  const k1 = crackAt / (thickness / 2), k2 = flakeAt / (thickness / 2), x1 = new Float32Array(n).fill(1e3), x2 = new Float32Array(n).fill(1e3);
  const p = new Float32Array(n * 3), nt = new Float32Array(tris.length), ct = new Float32Array(tris.length), { min, max } = box;
  for (let f = 1; f < frames; f++) {
    for (let c = 0; c < 3; c++) { const sc = (max[c] - min[c]) / 65534, m0 = min[c] + 32767 * sc; for (let i = c; i < n * 3; i += 3) p[i] = Q[f * n * 3 + i] * sc + m0; }
    for (let t = 0; t < tris.length / 3; t++) {
      const a = tris[t * 3] * 3, b = tris[t * 3 + 1] * 3, c = tris[t * 3 + 2] * 3, ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1;
      nt[t * 3] = nx / l; nt[t * 3 + 1] = ny / l; nt[t * 3 + 2] = nz / l;
      for (let i = 0; i < 3; i++) ct[t * 3 + i] = (p[a + i] + p[b + i] + p[c + i]) / 3;
    }
    for (let e = 0; e < inner.length; e += 4) {
      const t1 = inner[e + 2] * 3, t2 = inner[e + 3] * 3, d = nt[t1] * nt[t2] + nt[t1 + 1] * nt[t2 + 1] + nt[t1 + 2] * nt[t2 + 2];
      const kk = Math.acos(Math.min(1, Math.max(-1, d))) / (Math.hypot(ct[t1] - ct[t2], ct[t1 + 1] - ct[t2 + 1], ct[t1 + 2] - ct[t2 + 2]) || 1);
      for (const i of [inner[e], inner[e + 1]]) { if (kk > k1 && x1[i] > 1e2) x1[i] = travel[f]; if (kk > k2 && x2[i] > 1e2) x2[i] = travel[f]; }
    }
  }
  return { crack: x1, flake: x2 };
}

function shellView(THREE, TSL, points, tris, kind, paint, T = {}, axes = [0, 1], can = null, crease = null) {
  const g = new THREE.BufferGeometry(), pos = new THREE.BufferAttribute(new Float32Array(points * 3), 3), nrm = new THREE.BufferAttribute(new Float32Array(points * 3), 3);
  pos.setUsage(THREE.DynamicDrawUsage); nrm.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position', pos); g.setAttribute('normal', nrm); g.setIndex(new THREE.BufferAttribute(tris, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 10);
  let mat;
  if (kind === 'can') {
    // a can: bare brushed aluminium at its necks and a plain lacquered red band round its body (no print), per point
    g.setAttribute('paint', new THREE.BufferAttribute(paint, 1));
    const p = TSL.attribute('paint', 'float');
    if (can) mat = printedCan(THREE, TSL, metal(THREE, { color: 0xffffff, roughness: 0.3, physical: true }), T, can);
    else if (T.steel) mat = brushedAluminium(TSL, metal(THREE, { color: 0xdfe3e8, roughness: 0.26, physical: true }), T.steel, p);
    else {
      mat = metal(THREE, { color: 0xdfe3e8, roughness: 0.26 });
      mat.colorNode = TSL.mix(TSL.vec3(0.87, 0.89, 0.91), TSL.vec3(0.62, 0.05, 0.07), p);
      mat.metalnessNode = TSL.mix(TSL.float(1), TSL.float(0.35), p);
      mat.roughnessNode = TSL.mix(TSL.float(0.26), TSL.float(0.18), p);
    }
  } else if (crease) {
    g.setAttribute('crack', new THREE.BufferAttribute(crease.crack, 1)); g.setAttribute('flake', new THREE.BufferAttribute(crease.flake, 1));
    mat = paintedPanel(THREE, TSL, metal(THREE, { color: 0xffffff, roughness: 0.32, metalness: 0 }), T, crease.at, axes);
  } else {
    mat = metal(THREE, { color: 0x9aa0a7, roughness: 0.42, metalness: 0.85 });   // cold-rolled steel
    if (T.steel) rolledSteel(TSL, mat, T.steel, axes, { scale: 4 });
  }
  // (where each point stood, its first place: the photographs across the shell)
  const rest = new THREE.BufferAttribute(new Float32Array(points * 3), 3); g.setAttribute('rest', rest); let restSet = false;
  const mesh = new THREE.Mesh(g, mat); mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
  const set = P => {
    pos.array.set(P); pos.needsUpdate = true;
    if (!restSet) { rest.array.set(P); rest.needsUpdate = true; restSet = true; }
    const N = nrm.array, T = tris, A = P; N.fill(0);
    for (let k = 0; k < T.length; k += 3) {
      const a = T[k] * 3, b = T[k + 1] * 3, c = T[k + 2] * 3, ux = A[b] - A[a], uy = A[b + 1] - A[a + 1], uz = A[b + 2] - A[a + 2], vx = A[c] - A[a], vy = A[c + 1] - A[a + 1], vz = A[c + 2] - A[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      N[a] += nx; N[a + 1] += ny; N[a + 2] += nz; N[b] += nx; N[b + 1] += ny; N[b + 2] += nz; N[c] += nx; N[c + 1] += ny; N[c + 2] += nz;
    }
    for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
    nrm.needsUpdate = true;
  };
  return { mesh, set, dispose() { g.dispose(); mat.dispose(); } };
}

export function createPressStation(ctx, params = {}, kind) {
  const { THREE, station: st } = ctx, group = new THREE.Group(), bed = st.centre ?? [0, 0, 0];
  let meta = null, Q = null, view = null, P = null, seed = null, lastMs = 0, events = [], rim = null, topPoint = 0;
  const travelNow = ctx.TSL.uniform(0);   // (the panel's paint: the press's travel now, m)
  const speed = st.press?.speed ?? PRESS_SPEED;
  // (the platen starts meta.approach above the can and closes at the ram's speed: the can's travel counts from contact)
  const gap = () => meta?.approach ?? 0;
  const travelAt = t => Math.min(Math.max(Math.max(t, 0) * speed - gap(), 0), meta ? meta.travel[meta.travel.length - 1] : 0);
  const frameAt = x => { const T = meta.travel; let lo = 0, hi = T.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (T[m] <= x) lo = m; else hi = m; } return [lo, hi > lo ? Math.min(1, Math.max(0, (x - T[lo]) / (T[hi] - T[lo]))) : 0]; };
  const inst = {
    group, duration: 6, fps: 1000, ballOut: null,
    press: {
      speed, height: 0, maxForce: 0, peak: null, source: '',
      travel: t => travelAt(t),
      force: t => { if (!meta) return 0; const [k, a] = frameAt(travelAt(t)), L = meta.load; return L[k] + ((L[k + 1] ?? L[k]) - L[k]) * a; },
      platenY: t => bed[1] + inst.press.height + gap() - Math.min(Math.max(t, 0) * speed, gap() + (meta ? meta.travel[meta.travel.length - 1] : 0)),
    },
    pose(t) {
      if (!Q) return;
      const t0 = performance.now(), n = meta.points, [k, a] = frameAt(travelAt(t)), k1 = Math.min(meta.frames - 1, k + 1), o0 = k * n * 3, o1 = k1 * n * 3, { min, max } = meta.box;
      for (let c = 0; c < 3; c++) { const sc = (max[c] - min[c]) / 65534, m0 = min[c] + 32767 * sc, off = bed[c]; for (let i = c; i < n * 3; i += 3) { const x0 = Q[o0 + i] * sc + m0; P[i] = x0 + (Q[o1 + i] * sc + m0 - x0) * a + off - seed[i]; } }
      view.set(P); travelNow.value = travelAt(t);
      if (rim) rim.position.set(bed[0], P[topPoint * 3 + 1], bed[2]);
      lastMs = performance.now() - t0;
    },
    ball() { return null; },
    events(t0, t1) { const lo = Math.min(t0, t1), hi = Math.max(t0, t1); return events.filter(e => e.t >= lo && e.t < hi); },
    async warm(renderer, camera) {
      if (!Q) {
        const url = ctx.dataUrl, get = async n => (await fetch(url + n)).arrayBuffer();
        meta = await (await fetch(url + 'meta.json')).json();
        const [q, tr] = await Promise.all(['positions', 'tris'].map(get));
        Q = new Int16Array(q); P = new Float32Array(meta.points * 3); seed = new Float32Array(meta.points * 3);
        // (the can's imperfection seed, a tenth of a millimetre at most, drawn out: each point's radial departure in the first
        // frame from the mean radius, taken off every frame, so the can is a true cylinder until the load folds it; the panel
        // and anything without a radius keep their points; canR: that mean radius, the can's)
        let canR = 0;
        if (kind === 'can') {
          const { min: b0, max: b1 } = meta.box, s0 = [0, 1, 2].map(c => (b1[c] - b0[c]) / 65534), at = (i, c) => Q[i * 3 + c] * s0[c] + b0[c] + 32767 * s0[c];
          let cx = 0, cz = 0; for (let i = 0; i < meta.points; i++) { cx += at(i, 0); cz += at(i, 2); } cx /= meta.points; cz /= meta.points;
          const R = new Float32Array(meta.points); let rm = 0; for (let i = 0; i < meta.points; i++) { R[i] = Math.hypot(at(i, 0) - cx, at(i, 2) - cz); rm += R[i]; } rm /= meta.points; canR = rm;
          for (let i = 0; i < meta.points; i++) { const d = (R[i] - rm) / Math.max(R[i], 1e-9); seed[i * 3] = (at(i, 0) - cx) * d; seed[i * 3 + 2] = (at(i, 2) - cz) * d; }
        }
        // the paint, by each point's height in the first frame: the band from 12 % to 88 % of the can's height
        const paint = new Float32Array(meta.points), { min, max } = meta.box, sc = (max[1] - min[1]) / 65534;
        for (let i = 0; i < meta.points; i++) { const y = (Q[i * 3 + 1] + 32767) * sc; const f = y / (max[1] - min[1]); paint[i] = f > 0.12 && f < 0.88 ? 1 : 0; }
        const T = await bondsTextures(THREE), ext = [0, 1, 2].map(c => meta.box.max[c] - meta.box.min[c]), axes = [0, 1, 2].sort((a, b) => ext[b] - ext[a]).slice(0, 2);
        // (the can: its print, its front panel turned to the station's camera; the rolled rim at the top, which rides on the
        // platen with the top ring, the lid under it, and the heel round the foot, bare aluminium: on the wall's radius in the
        // first frame (the bake's box is wider, by the folds), the rim's top at the top ring, which is on the platen's face,
        // and the heel's foot on the bed, so neither reaches into the steel; scenes/bonds/press-contact.ts)
        let can = null, bare = null;
        if (kind === 'can') {
          const az = (st.shot?.azimuth ?? 0) * Math.PI / 180, height = meta.box.max[1] - meta.box.min[1];
          can = { centre: bed, height, front: Math.atan2(Math.cos(az), Math.sin(az)) };
          printTexture ??= canPrint(THREE);
          bare = metal(THREE, { color: 0xd9dde2, roughness: 0.32 }); bare.envMapIntensity = 0.45;
          const R = canR, rollR = 0.0012, heelR = 0.0014;
          rim = new THREE.Group();
          const roll = new THREE.Mesh(new THREE.TorusGeometry(R - 0.0004, rollR, 10, 96), bare); roll.rotation.x = Math.PI / 2; roll.position.y = -rollR;
          const lid = new THREE.Mesh(new THREE.CircleGeometry(R - 0.0012, 64), bare); lid.rotation.x = -Math.PI / 2; lid.position.y = -2 * rollR - 0.0003; rim.add(roll, lid);
          const heel = new THREE.Mesh(new THREE.TorusGeometry(R - 0.0008, heelR, 10, 96), bare); heel.rotation.x = Math.PI / 2; heel.position.set(bed[0], bed[1] + heelR, bed[2]);
          roll.name = 'can:rim'; lid.name = 'can:lid'; heel.name = 'can:heel';
          for (const o of [roll, lid, heel]) { o.castShadow = true; o.receiveShadow = true; }
          group.add(rim, heel);
          topPoint = 0; for (let i = 0; i < meta.points; i++) if (Q[i * 3 + 1] > Q[topPoint * 3 + 1]) topPoint = i;
        }
        const tri = new Uint32Array(tr), crease = kind === 'can' ? null : { ...panelCrease(Q, tri, meta.points, meta.frames, meta.box, meta.travel), at: travelNow };
        view = shellView(THREE, ctx.TSL, meta.points, tri, kind, paint, can ? { ...T, print: printTexture } : T, axes, can, crease); view.mesh.name = `${kind}:shell`; group.add(view.mesh);
        const Tr = meta.travel, L = meta.load;
        inst.duration = (gap() + Tr[Tr.length - 1]) / speed;
        inst.press.height = meta.box.max[1] - meta.box.min[1];
        // (the can's metal and clearcoat and the panel's paint reflect the lab where the press stands: STAGE's nearest probe,
        // stage/probes.js; none with ?noprobes, then the studio as before)
        { const at = [bed[0], bed[1] + inst.press.height / 2, bed[2]]; ctx.probes?.apply(view.mesh.material, { at }); if (bare) ctx.probes?.apply(bare, { at }); }
        inst.press.maxForce = Math.max(...L);
        { const tp = Tr[L.indexOf(Math.max(...L.slice(0, Math.max(2, Math.ceil(L.length / 10)))))]; inst.press.peak = { force: meta.peakLoad, travel: tp, t: (gap() + tp) / speed }; }
        inst.press.source = kind === 'can' ? `peak ${meta.peakLoad} N, measured ${meta.measuredPeak} N (${meta.source})` : `buckling ${meta.peakLoad} N, Euler ${meta.eulerLoad} N`;
        // events: each fold is a dent where the load falls from a local peak (the wall giving way)
        for (let i = 1; i + 1 < L.length; i++) if (L[i] > L[i - 1] && L[i] >= L[i + 1] && L[i] > 0.3 * inst.press.maxForce) events.push({ t: (gap() + Tr[i]) / speed, kind: 'dent', p: [bed[0], bed[1] + inst.press.height - Tr[i], bed[2]], speed: 0, energy: 0, mass: 0, size: 0.03, material: kind === 'can' ? 'aluminium' : 'steel', force: L[i] });
        inst.pose(0);
      }
      await warmStudio(THREE, renderer, ctx.scene);
      await renderer.compileAsync(group, camera, ctx.scene);
    },
    stats() { return { ms: lastMs, pieces: 1, particles: 0, triangles: meta ? meta.points * 2 : 0 }; },
    dispose() { view?.dispose(); },
  };
  return inst;
}
