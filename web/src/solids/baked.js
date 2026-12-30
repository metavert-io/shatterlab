// SOLIDS' baked stations for the page (and the strip tool): the files tools/solids/lib.mjs writes (format 4), played back at
// any time and either way. The mesh stays where it was made (rest positions and normals, uploaded once); each frame only
// the pieces' transforms change (a small storage buffer the vertex shader reads: daedala/nodes/fragments' pose), and over
// the MPM frames the bending pieces' own displacements (one int8 range of one attribute). Crumbling regions are shown until
// they spread, then their dust flies on: drag, landing on the floor or the support, then gone. The pieces' motion between
// kept frames is xf.js's (the checks use the same): each piece's centre in a straight line, its rotation at its own spin.
//   const d = await loadBaked(url => fetch(url).then(r => r.arrayBuffer()), 'data/solids/concrete/')
//   const t = createBaked(THREE, d) -> { group, duration, fps, pose(t), ball(t), ballOut, events(t0, t1), warm, stats, dispose }
import { fragmentGeometry, fragmentMaterial } from 'daedala/nodes/fragments';
import { SOLIDS } from 'daedala/solvers/mpm-solid-materials';
import { decodeMotion, poseAt, frameAt, mpmFrame, mpmTime, mpmStep } from './xf.js';
import { trackAt } from '../shared/track.js';
import { instancedArray, uniform, instancedBufferAttribute, positionLocal, positionView, float, vec3, vec4, exp, log, sqrt, min, max, select, clamp, cos, sin, cross, dot, length, normalize, hash, instanceIndex, dFdx, dFdy, varying, cameraPosition, modelWorldMatrix, smoothstep, mx_noise_float, mix, pow } from 'three/tsl';

const FILES = { mesh_rest: Float32Array, mesh_nrm: Int8Array, mesh_piece: Uint16Array, mesh_index: Uint32Array, xf: Int16Array, resid: Int8Array, resid_scale: Float32Array, mpm_ball: Float32Array, rigid_ball: Float32Array, dust: Float32Array, dust2: Float32Array, whole_rest: Float32Array, whole_nrm: Int8Array, whole_index: Uint32Array };
// (chips fade out between these distances from the camera, m: see the dust material; and their vertices' radii, 0.8 to 1.2
// at random, are divided by the cube root of the mean of their cube, (1.2^4 - 0.8^4) / 1.6, so a chip's volume is its
// particles' on average)
const NEAR0 = 0.1, NEAR1 = 0.25, JAG_MEAN = Math.cbrt((1.2 ** 4 - 0.8 ** 4) / 1.6);
const FILES4 = { xf_box: Float32Array, piece_rest: Float32Array, dust3: Float32Array };

export async function loadBaked(load, base) {
  const meta = JSON.parse(new TextDecoder().decode(await load(base + 'meta.json')));
  // (format 5: format 4's pieces (centres in their own boxes, spin, held at rest) and each dust chip's own shape, turn and
  // spin; earlier bakes drew every chip as one shape turned one way, and are refused)
  if (meta.format !== 5) throw new Error(`${base}: bake format ${meta.format ?? 1}; rebake (tools/solids/bake-${meta.station}.mjs)`);
  const d = { meta };
  // (meta.arrive: when the crack reached each vertex, mesh_arrive; a bake before it draws every fracture face at once)
  await Promise.all(Object.entries({ ...FILES, ...(meta.format >= 4 ? FILES4 : {}), ...(meta.arrive ? { mesh_arrive: Uint16Array } : {}), ...(meta.gone ? { mesh_gone: Uint16Array } : {}) }).map(async ([k, T]) => { d[k] = new T(await load(base + k)); }));
  return d;
}

const unpackNormals = (n8, V) => { const n = new Float32Array(V * 3), c = new Float32Array(V); for (let v = 0; v < V; v++) { for (let e = 0; e < 3; e++) n[v * 3 + e] = n8[v * 4 + e] / 127; c[v] = Math.max(0, n8[v * 4 + 3] / 127); } return { n, c }; };

// the target's box at rest (world), from its whole mesh
export function restBox(d) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], X = d.whole_rest;
  for (let v = 0; v < X.length; v += 3) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], X[v + c]); hi[c] = Math.max(hi[c], X[v + c]); }
  return { min: lo, max: hi };
}

// o: { maps (looks.js), depthOf ((x, y, z) world -> m below the target's skin: the glaze's band), crush ({ at (world),
// radius }: where the blow crushes it, shown from the contact on) }
export function createBaked(THREE, d, o = {}) {
  const m = d.meta, V = m.vertexCount, P = m.pieces, g = 9.81, ND = m.bending?.vertices ?? 0;
  // (the material's look as Daedala draws it now, not the copy the bake wrote: how it looks is not part of the run)
  const look = SOLIDS[m.material]?.look ?? m.look;
  const { n: nrm, c: crack } = unpackNormals(d.mesh_nrm, V);
  const depthAt = X => { if (!o.depthOf) return undefined; const out = new Float32Array(X.length / 3); for (let v = 0; v < out.length; v++) out[v] = o.depthOf(X[v * 3], X[v * 3 + 1], X[v * 3 + 2]); return out; };
  // (each fracture face drawn from when the bake's crack reached it, s after the contact: the front's time, sinceContact)
  const arrive = d.mesh_arrive ? Float32Array.from(d.mesh_arrive, a => (a === m.arrive.never ? 1e3 : a * m.arrive.unit)) : null;
  // (meta.gone, the wood: when each vertex of a chunk of eroded material went, mesh_gone; nothing drawn of it from then)
  const gone = arrive && d.mesh_gone ? Float32Array.from(d.mesh_gone, a => (a === m.gone.never ? 1e3 : a * m.gone.unit)) : null;
  const sinceContact = uniform(-1), front = arrive ? { time: sinceContact, gone: !!gone } : undefined;
  const geometry = fragmentGeometry({ position: d.mesh_rest, normal: nrm, crack, piece: d.mesh_piece, index: d.mesh_index, depth: depthAt(d.mesh_rest), arrive, ...(gone ? { gone } : {}) }, THREE);
  // the bending vertices' displacements (normalised int8, scaled per frame)
  // (static usage: three r187 uploads every dynamic attribute every frame; this one is re-sent only when its frame changes)
  // (two frames' worth, k0 and k1: over the MPM frames each vertex is drawn between its places at the two)
  const residAttr = new THREE.BufferAttribute(new Int8Array(V * 3), 3, true), resid1Attr = new THREE.BufferAttribute(new Int8Array(V * 3), 3, true);
  geometry.setAttribute('residual', residAttr); geometry.setAttribute('residual1', resid1Attr);
  const xf = instancedArray(P * 4, 'vec4'), residualScale = uniform(0), residualScale1 = uniform(0), mixU = uniform(0);
  // (o.maps: photographed materials laid on, looks.js's solidMaps; without them the drawn look)
  // (with the crack's arrival the crushed ice shows on each vertex once the damage has reached it, and the whole, drawn only
  // until the first crack, shows none; without it, from the contact over 0.3 ms, chosen)
  const crushOn = uniform(0), crush = o.crush ? { ...o.crush, show: crushOn } : undefined;
  const material = fragmentMaterial(THREE, look, { grainAxis: m.grainAxis ?? [1, 0, 0], maps: o.maps ?? undefined, depth: !!o.depthOf, crush, front, pose: { xf, residualScale, blend: { mix: mixU, residualScale1 } } });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
  // the target whole, before the first crack reaches a fracture face (meta.arrive.first, xf.js's frameAt; shown or not by
  // draw range, never by visibility)
  const WV = m.whole.vertexCount, wn = unpackNormals(d.whole_nrm, WV);
  const wgeo = fragmentGeometry({ position: d.whole_rest, normal: wn.n, crack: new Float32Array(WV), piece: new Uint16Array(WV), index: d.whole_index, depth: depthAt(d.whole_rest) }, THREE);
  const wmat = fragmentMaterial(THREE, look, { grainAxis: m.grainAxis ?? [1, 0, 0], maps: o.maps ?? undefined, depth: !!o.depthOf, crush });
  const whole = new THREE.Mesh(wgeo, wmat); whole.castShadow = true; whole.receiveShadow = true; whole.frustumCulled = false;
  const group = new THREE.Group(); group.add(mesh, whole);
  // (the one or the other drawn: hidden rather than drawn with an empty range, which the GPU warns about)
  const showWhole = on => { whole.visible = on; mesh.visible = !on; };
  // dust chips: one instanced mesh, flown on the GPU from each chip's start, velocity and drag (only the time changes per
  // frame): across, quadratic drag (s = L ln(1 + v t / L)); up and down, gravity with drag (tau); landed after its landing
  // time; gone at its end time (half a second after it lands, 0.3 s after it was thrown if under a millimetre, two seconds at
  // most), shrinking from its landing. At most meta.dustCap chips (the heaviest). Each its own shape (axes 1 : b/a : c/a,
  // its volume its particles'), turned its own way when thrown and tumbling at its spin until it lands. The chips are
  // sorted by the time they were thrown, so only those already thrown are drawn (count).
  // (wood's are splinters (meta.dustShape): a six-sided rod along x, 2 long and 2 across, three rings along it, its ends
  // frayed below)
  const splinters = m.dustShape === 'splinters';
  const nd = Math.max(1, d.dust.length / 8), tNow = uniform(-1);
  const dustGeo = splinters ? new THREE.CylinderGeometry(1, 1, 2, 6, 3).rotateZ(-Math.PI / 2).toNonIndexed() : new THREE.IcosahedronGeometry(1, 1);
  const A0 = new Float32Array(nd * 4), A1 = new Float32Array(nd * 4), A2 = new Float32Array(nd * 4), A3 = new Float32Array(nd * 4), A4 = new Float32Array(nd * 4), T0s = new Float32Array(nd).fill(1e9);
  // (the base, an 80-face geodesic of radius 1, holds VB (summed over its faces); scaled by k (1, b/a, c/a) it holds the
  // chip's volume, size^3, when k = size / cbrt(VB b/a c/a); its vertices moved in and out (below) keep that on average)
  const VB = (P3 => { let v = 0; for (let i = 0; i < P3.length; i += 9) v += (P3[i] * (P3[i + 4] * P3[i + 8] - P3[i + 5] * P3[i + 7]) - P3[i + 1] * (P3[i + 3] * P3[i + 8] - P3[i + 5] * P3[i + 6]) + P3[i + 2] * (P3[i + 3] * P3[i + 7] - P3[i + 4] * P3[i + 6])) / 6; return v; })(dustGeo.attributes.position.array);
  for (let j = 0; j < d.dust.length / 8; j++) {
    const ba = d.dust3[j * 8 + 3], ca = d.dust3[j * 8 + 7];
    A0.set([d.dust[j * 8], d.dust[j * 8 + 1], d.dust[j * 8 + 2], d.dust[j * 8 + 3]], j * 4);
    A1.set([d.dust[j * 8 + 4], d.dust[j * 8 + 5], d.dust[j * 8 + 6], d.dust[j * 8 + 7] / Math.cbrt(VB * ba * ca)], j * 4);
    A2.set([d.dust2[j * 4], d.dust2[j * 4 + 1], d.dust2[j * 4 + 2], d.dust2[j * 4 + 3]], j * 4); T0s[j] = d.dust[j * 8 + 3];
    A3.set(d.dust3.subarray(j * 8, j * 8 + 4), j * 4); A4.set(d.dust3.subarray(j * 8 + 4, j * 8 + 8), j * 4);
  }
  const iba = a => instancedBufferAttribute(new THREE.InstancedBufferAttribute(a, 4));
  const dp = iba(A0), dv = iba(A1), dl = iba(A2), dr = iba(A3), dw = iba(A4);
  // (half the material's own albedo, rough: small chips caught by the key and the overhead softbox read as white specks;
  // wood's splinters fresh wood, its earlywood colour, streaked along their length by the fibres in them (chosen))
  const wood = look.kind === 'wood';
  const dustMat = new THREE.MeshStandardNodeMaterial({ color: new THREE.Color(...(look.inner ?? look.outer ?? look.light).map(x => x * (wood ? 1 : 0.5))), roughness: 0.9, metalness: 0 });
  // (splinters: each its own shade, from fresh-split wood, paler than the board's weathered face, to its latewood's dark
  // (chosen: the even spread of a split board's slivers in photographs), streaked along its length)
  if (wood) {
    const hc = hash(float(instanceIndex).add(911)), tone = splinters ? mix(vec3(...look.light).mul(1.2), vec3(...(look.dark ?? look.light)).mul(0.9), hc.mul(hc)) : vec3(...look.light);
    dustMat.colorNode = tone.mul(mx_noise_float(vec3(positionLocal.y.mul(9), positionLocal.z.mul(9), float(instanceIndex).mul(0.37))).mul(0.25).add(0.85));
  }
  {
    const tau = dl.x, tl = dl.y, Ld = dl.z, tEnd = dl.w, tt = max(min(tNow, tl).sub(dp.w), 0), e = float(1).sub(exp(tt.negate().div(tau)));
    const vh = max(sqrt(dv.x.mul(dv.x).add(dv.z.mul(dv.z))), 1e-6), sh = Ld.mul(log(float(1).add(vh.mul(tt).div(Ld)))).div(vh);
    const at = vec3(dp.x.add(dv.x.mul(sh)), dp.y.add(dv.y.add(tau.mul(g)).mul(tau).mul(e)).sub(tau.mul(g).mul(tt)), dp.z.add(dv.z.mul(sh)));
    // (shrinking to nothing from its landing to its end, half a second; a fine chip gone in the air over its last 0.15 s)
    const life = clamp(tEnd.sub(tNow).div(max(tEnd.sub(min(tl, tEnd.sub(0.15))), 1e-3)), 0, 1);
    const size = select(tNow.lessThan(dp.w), float(0), dv.w.mul(life));
    // (turned: first its turn when thrown, then its spin over its flight, about a fixed axis (Rodrigues))
    const rod = (v, rv) => { const th = length(rv), k = rv.div(max(th, 1e-9)), c = cos(th); return v.mul(c).add(cross(k, v).mul(sin(th))).add(k.mul(dot(k, v).mul(float(1).sub(c)))); };
    // (broken, not a regular solid: each vertex of the base moved in or out by up to a fifth of its radius, by a hash of
    // the vertex's place and the chip (the same for a vertex shared by faces, so the chip stays closed; chosen: enough that
    // no two chips share an outline and none seen close reads as a regular polyhedron); its faces lit flat, from the
    // drawn surface itself (the screen derivatives of its view place), so every facet takes the light its own way)
    const hv = hash(dot(positionLocal, vec3(12.9898, 78.233, 37.719)).mul(1000).add(2e5).add(float(instanceIndex).mul(7919)));
    // (a splinter's ends frayed: torn fibres of uneven length (each end vertex drawn in by up to a third of the half
    // length) and narrowing toward its tips (to between 0.3 and 1 of its width), and its sides uneven by 15 %: chosen)
    const endness = smoothstep(0.6, 1.0, positionLocal.x.abs()), hv2 = hash(hv.mul(31.7).add(float(instanceIndex)));
    const local = splinters
      ? vec3(positionLocal.x.mul(float(1).sub(endness.mul(hv).mul(0.33))), positionLocal.y, positionLocal.z).mul(vec3(1, float(1).sub(endness.mul(float(0.7).mul(hv2))).mul(hv.mul(0.3).add(0.85)), float(1).sub(endness.mul(float(0.7).mul(hv2))).mul(hv.mul(0.3).add(0.85))))
      : positionLocal.mul(float(0.8).add(hv.mul(0.4)).div(JAG_MEAN));
    // (a chip's size is its volume's cube root, its long half-axis drawn that long; a splinter's its length L from the same
    // volume, pi/4 L^3 (1/A)(cb/A) with its two aspects (dr.w = 1/A, dw.w = cb/A), its rod 2 long drawn L/2 a unit)
    const ax = vec3(1, dr.w, dw.w), spun = dw.xyz.mul(tt);
    const half = splinters ? size.mul(pow(float(4 / Math.PI).div(dr.w.mul(dw.w)), 1 / 3)).mul(0.5) : size;
    dustMat.positionNode = at.add(rod(rod(local.mul(ax).mul(half), dr.xyz), spun));
    const nf = normalize(cross(dFdx(positionView), dFdy(positionView))), nFace = select(dot(nf, positionView).greaterThan(0), nf.negate(), nf);
    dustMat.normalNode = nFace;
    // (a chip nearer the lens than a quarter of a metre fades out, gone at 0.1 m (chosen: the director's nearest shot looks
    // at its subject from 0.75 m (lab.json), so a chip that near is far out of focus, where a real lens would blur a few
    // millimetres to a faint smear; the page's depth of field does not reach that near). Dithered (alpha hash), so it stays
    // in the opaque pass)
    dustMat.alphaHash = true;
    const fade = varying(smoothstep(NEAR0, NEAR1, length(modelWorldMatrix.mul(vec4(at, 1)).xyz.sub(cameraPosition))));
    dustMat.opacityNode = fade;
    // (ice's chips are clear ice a grid cell across (3.5 mm), not snow: a clear body, the faint blue-grey the pieces'
    // breaks have where they are clear (daedala/nodes/fragments' ice), a third opaque (chosen, 0.3: a chip a few pixels
    // across, frosted as the pieces' breaks are or lit white, read as a white blob at play distance); a thin white rim
    // only on the facets seen edge-on (within about 7 degrees of it: chosen), and as solid as Fresnel's reflectance
    // makes it at a slant (Schlick, F0 0.018 for ice); its fracture facets smooth (roughness 0.05-0.2, chosen), each
    // lit flat, so a facet turned to the key glints whole and the spray sparkles. White and nearly opaque only where
    // thrown from inside the crushed zone (o.crush, as the pieces' look has it): crushed ice. Drawn before the pieces
    // (renderOrder), so a chip behind a clear piece shows through it; unsorted among themselves, and faint enough that
    // the order does not show)
    if (look.kind === 'ice') {
      const fz = hash(float(instanceIndex).add(577));
      const crushed = o.crush ? smoothstep(o.crush.radius, o.crush.radius * 0.35, length(dp.xyz.sub(vec3(...o.crush.at)))) : float(0);
      const F0 = ((1.31 - 1) / (1.31 + 1)) ** 2, c = float(1).sub(dot(nFace, normalize(positionView).negate()).abs()).clamp(0, 1);
      const F = float(F0).add(float(1 - F0).mul(c.mul(c).mul(c).mul(c).mul(c))), rim = smoothstep(0.88, 0.97, c);
      dustMat.colorNode = mix(mix(vec3(...look.outer).mul(0.14), vec3(0.93, 0.95, 0.97), rim), vec3(0.93, 0.95, 0.97), crushed);
      dustMat.roughnessNode = mix(mix(float(0.05), float(0.2), fz), float(0.7), crushed);
      dustMat.alphaHash = false; dustMat.transparent = true; dustMat.depthWrite = false;
      dustMat.opacityNode = max(max(max(float(0.3), rim.mul(0.85)), crushed.mul(0.97)), F).mul(fade);
    }
  }
  const dust = new THREE.InstancedMesh(dustGeo, dustMat, nd); dust.frustumCulled = false; dust.castShadow = false; group.add(dust);
  if (dustMat.transparent) dust.renderOrder = -1;
  // (the camera the chips were last drawn with, for scripted probes)
  let dustCam = null; dust.onBeforeRender = (r, s, cam) => { dustCam = cam; };
  const F0 = m.frames, XA = xf.value.array, M = decodeMotion(m, d), X0 = M.X0, ps = new Array(8);
  // the transforms into the storage buffer, two slots a piece: xf.js's pose (centre c, rotation R) as the shader's
  // x = t + R (X + r), t = c - R X0. Over the MPM frames the two kept frames either side (the shader draws each vertex on
  // the line between its places at the two); after them the pose at fr in both
  const put = (p, slot) => {
    const o = p * 16 + slot * 8, [x, y, z, w] = [ps[4], ps[5], ps[6], ps[7]], v = [X0[p * 3], X0[p * 3 + 1], X0[p * 3 + 2]];
    const ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2], iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2];
    XA[o] = ps[0] - (ix * w + iw * -x + iy * -z - iz * -y); XA[o + 1] = ps[1] - (iy * w + iw * -y + iz * -x - ix * -z); XA[o + 2] = ps[2] - (iz * w + iw * -z + ix * -y - iy * -x);
    XA[o + 3] = ps[3]; XA[o + 4] = x; XA[o + 5] = y; XA[o + 6] = z; XA[o + 7] = w;
  };
  const setXf = fr => {
    const k0 = Math.floor(fr), mpm = fr < F0 - 1;
    for (let p = 0; p < P; p++) {
      if (mpm) { poseAt(M, m, k0, p, ps); put(p, 0); poseAt(M, m, k0 + 1, p, ps); put(p, 1); }
      else { poseAt(M, m, fr, p, ps); put(p, 0); put(p, 1); }
    }
    mixU.value = mpm ? fr - k0 : 0;
    setResid(mpm ? k0 : F0 - 1, mpm ? k0 + 1 : F0 - 1);
    xf.value.needsUpdate = true;
  };
  // (the bending vertices' displacements of frames k0 and k1, each re-sent only when its frame changes)
  const residFrame = [-1, -1];
  const setResid = (k0, k1) => {
    if (!ND) return;
    [[residAttr, k0, residualScale], [resid1Attr, k1, residualScale1]].forEach(([at, k, sc], j) => {
      if (residFrame[j] === k) return; residFrame[j] = k;
      at.array.set(d.resid.subarray(k * ND * 3, (k + 1) * ND * 3)); sc.value = d.resid_scale[k];
      at.clearUpdateRanges(); at.addUpdateRange(0, ND * 3); at.needsUpdate = true;
    });
  };
  let lastMs = 0;
  // (drawn: the chips already thrown and not yet gone, by the sorted start times; none at all before the first)
  const tLast = d.dust2.length ? Math.max(...Array.from({ length: d.dust2.length / 4 }, (_, j) => d.dust2[j * 4 + 3])) : -1;
  const setDust = t => {
    tNow.value = t;
    let lo = 0, hi = d.dust.length / 8; while (lo < hi) { const mid = (lo + hi) >> 1; if (T0s[mid] <= t) lo = mid + 1; else hi = mid; }
    dust.count = Math.max(1, lo); dust.visible = lo > 0 && t < tLast;
  };
  let shown = null, lastT = NaN, lastFr = -1;
  function pose(t) {
    const t0 = performance.now(), fr = frameAt(m, t);
    if (fr < 0) { if (shown !== 'whole') { showWhole(true); shown = 'whole'; } }
    else {
      if (shown !== 'pieces') { showWhole(false); shown = 'pieces'; }
      setXf(fr);
    }
    setDust(t);
    crushOn.value = front ? 0 : Math.min(1, Math.max(0, (t - m.tContact) / 3e-4)); sinceContact.value = t - m.tContact;
    lastT = t; lastFr = fr;
    lastMs = performance.now() - t0;
  }
  // (for scripted probes: the time last posed, and where what went to the GPU puts each piece's centre and farthest vertex,
  // [piece] centre3 rim3 shown)
  group.userData.solidsProbe = () => {
    const out = new Float32Array(P * 7), a = mixU.value;
    const at1 = (o, X) => { const [x, y, z, w] = [XA[o + 4], XA[o + 5], XA[o + 6], XA[o + 7]], ix = w * X[0] + y * X[2] - z * X[1], iy = w * X[1] + z * X[0] - x * X[2], iz = w * X[2] + x * X[1] - y * X[0], iw = -x * X[0] - y * X[1] - z * X[2]; return [XA[o] + ix * w + iw * -x + iy * -z - iz * -y, XA[o + 1] + iy * w + iw * -y + iz * -x - ix * -z, XA[o + 2] + iz * w + iw * -z + ix * -y - iy * -x]; };
    const at = (p, X) => { const u = at1(p * 16, X), w = at1(p * 16 + 8, X); return [0, 1, 2].map(c => u[c] + (w[c] - u[c]) * a); };
    for (let p = 0; p < P; p++) { const v = M.far[p]; out.set(at(p, [X0[p * 3], X0[p * 3 + 1], X0[p * 3 + 2]]), p * 7); out.set(v < 0 ? [0, 0, 0] : at(p, [d.mesh_rest[v * 3], d.mesh_rest[v * 3 + 1], d.mesh_rest[v * 3 + 2]]), p * 7 + 3); out[p * 7 + 6] = XA[p * 16 + 3]; }
    return { station: m.station, t: lastT, fr: lastFr, solid: m.solidPieces, pieces: Array.from(out), chips: chipsSeen(lastT) };
  };
  // (the chips drawn at t as the shader places them, the five that look biggest from the camera: their index, size (m, the
  // cube of their volume), longest drawn length (m), distance from the camera (m) and the angle the length takes (rad))
  const chipsSeen = t => {
    if (!dustCam || !(t >= 0)) return null;
    const e = dustCam.matrixWorld.elements, cp = [e[12], e[13], e[14]], gv = g, list = [];
    for (let j = 0; j < d.dust.length / 8; j++) {
      const t0 = A0[j * 4 + 3], tl = A2[j * 4 + 1], tEnd = A2[j * 4 + 3]; if (!(t >= t0 && t < tEnd)) continue;
      const tau = A2[j * 4], Ld = A2[j * 4 + 2], tt = Math.max(Math.min(t, tl) - t0, 0), ex = 1 - Math.exp(-tt / tau);
      const vh = Math.max(Math.hypot(A1[j * 4], A1[j * 4 + 2]), 1e-6), sh = Ld * Math.log(1 + vh * tt / Ld) / vh;
      const p = [A0[j * 4] + A1[j * 4] * sh, A0[j * 4 + 1] + (A1[j * 4 + 1] + tau * gv) * tau * ex - tau * gv * tt, A0[j * 4 + 2] + A1[j * 4 + 2] * sh];
      const life = Math.min(1, Math.max(0, (tEnd - t) / Math.max(tEnd - Math.min(tl, tEnd - 0.15), 1e-3))), len = 2 * A1[j * 4 + 3] * life;
      const dist = Math.hypot(p[0] - cp[0], p[1] - cp[1], p[2] - cp[2]);
      const x = Math.min(1, Math.max(0, (dist - NEAR0) / (NEAR1 - NEAR0))), fade = x * x * (3 - 2 * x);
      list.push({ j, size: d.dust[j * 8 + 7], len, dist, fade, angle: len / Math.max(dist, 1e-6), seen: fade * len / Math.max(dist, 1e-6), p });
    }
    return { camera: cp, fov: dustCam.fov, drawn: list.length, biggest: list.sort((a2, b2) => b2.seen - a2.seen).slice(0, 5) };
  };
  // (the ball between its stored frames: shared/track.js)
  function ball(t) {
    if (t < m.tContact) { const b = m.ballFree, dt = t - m.tContact; return { p: b.p.map((x, c) => x + b.v[c] * dt + (c === 1 ? -0.5 * g * dt * dt : 0)), v: b.v.map((x, c) => x + (c === 1 ? -g * dt : 0)) }; }
    if (t <= m.tHandoff) { const x = mpmFrame(m, t - m.tContact); return trackAt(d.mpm_ball, m.frames, x, mpmStep(m, Math.floor(x))); }
    return trackAt(d.rigid_ball, m.framesRigid, (t - m.tHandoff) * m.fpsRigid, 1 / m.fpsRigid);
  }
  pose(-1);
  return {
    group, mesh, duration: m.duration, fps: m.fps, ballOut: m.ballOut, meta: m, materials: [material, wmat],
    pose, ball, events: (a, b) => m.events.filter(e => e.t >= a && e.t < b),
    // (both meshes' and the dust's shaders, compiled under the loading bar)
    async warm(renderer, camera) { for (const t of [m.tContact + mpmTime(m, m.whole.frames) + 1e-6, m.tHandoff + 0.01, -1]) { pose(t); await renderer.compileAsync(group, camera); } },
    stats: () => ({ ms: lastMs, pieces: P, particles: m.particles, triangles: m.triangleCount }),
    dispose() { wgeo.dispose(); geometry.dispose(); material.dispose(); wmat.dispose(); dustGeo.dispose(); dustMat.dispose(); },
  };
}
