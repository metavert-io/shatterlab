// A baked wall's joints: when each one opened, and the mortar crumbs it let fall. Looks only: read from the bake's piece
// transforms after the fact, nothing here changes how a wall breaks.
//   jointBreaks(THREE, list, xf, np, frameTime, frames, lengthAxis, pieceBrick) -> { texture, pairs, floor, has }
//     (has: 1 a side, four a piece, where a brick stands beside it)
//     texture: a float texel a piece (1024 a row): the time its joint below, above, before and after (along the wall) first
//     opened by more than OPEN, or 1e9 if it never did; a side with no brick beside it (the wall's foot, top and ends)
//     when its piece has moved more than MOVED from where it stood
//   crumbsMesh(THREE, TSL, breaks, xf, np, frameTime, frames, uT, env) -> a mesh of mortar crumbs, falling from
//     each opened joint when it opens, bouncing once and coming to rest on the floor; placed in the vertex shader from uT,
//     the page's time, so scrubbing back and forth costs nothing a frame
const BW = 1024;
const OPEN = 0.001, MOVED = 0.003;   // (m: a joint 1 mm open has cracked through; chosen)

// a point's place at frame f, from where it stood (pl: about its piece at frame 0, in the piece's own frame)
function placeAt(xf, np, f, k, pl, out) {
  const i = (f * np + k) * 7, qx = xf[i + 3], qy = xf[i + 4], qz = xf[i + 5], qw = xf[i + 6], [vx, vy, vz] = pl;
  const tx = 2 * (qy * vz - qz * vy), ty = 2 * (qz * vx - qx * vz), tz = 2 * (qx * vy - qy * vx);
  out[0] = vx + qw * tx + (qy * tz - qz * ty) + xf[i]; out[1] = vy + qw * ty + (qz * tx - qx * tz) + xf[i + 1]; out[2] = vz + qw * tz + (qx * ty - qy * tx) + xf[i + 2];
  return out;
}
// a world point at frame 0 into piece k's own frame
function localOf(xf, np, k, p) {
  const i = k * 7, qx = -xf[i + 3], qy = -xf[i + 4], qz = -xf[i + 5], qw = xf[i + 6], vx = p[0] - xf[i], vy = p[1] - xf[i + 1], vz = p[2] - xf[i + 2];
  const tx = 2 * (qy * vz - qz * vy), ty = 2 * (qz * vx - qx * vz), tz = 2 * (qx * vy - qy * vx);
  return [vx + qw * tx + (qy * tz - qz * ty), vy + qw * ty + (qz * tx - qx * tz), vz + qw * tz + (qx * ty - qy * tx)];
}

export function jointBreaks(THREE, list, xf, np, frameTime, frames, lengthAxis, pieceBrick) {
  const L = lengthAxis === 2 ? 2 : 0, A = L === 2 ? 0 : 2;   // along the wall, and across it
  // each piece's box where it stood (its vertices at frame 0)
  const box = list.map((g, k) => {
    const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9], o = [0, 0, 0];
    for (let v = 0; v < g.position.length; v += 3) {
      placeAt(xf, np, 0, k, [g.position[v], g.position[v + 1], g.position[v + 2]], o);
      for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], o[c]); mx[c] = Math.max(mx[c], o[c]); }
    }
    return { mn, mx };
  });
  let floor = 1e9; for (const b of box) floor = Math.min(floor, b.mn[1]);
  const T = new Float32Array(BW * Math.max(1, Math.ceil(np / BW)) * 4).fill(1e9), has = new Uint8Array(np * 4), pairs = [];
  const tol = 0.0025, need = 0.005;
  const overlap = (a, b, c) => Math.min(a.mx[c], b.mx[c]) - Math.max(a.mn[c], b.mn[c]);
  // (neighbours: bricks' pieces whose boxes meet across a joint, above or after one another)
  for (let a = 0; a < np; a++) for (let b = 0; b < np; b++) {
    if (a === b || (pieceBrick && pieceBrick[a] === pieceBrick[b])) continue;
    const P = box[a], Q = box[b];
    if (overlap(P, Q, A) < need) continue;
    let sa, axis, along;
    if (Math.abs(Q.mn[1] - P.mx[1]) < tol && overlap(P, Q, L) > need) { sa = 1; axis = 1; along = L; }
    else if (Math.abs(Q.mn[L] - P.mx[L]) < tol && overlap(P, Q, 1) > need) { sa = 3; axis = L; along = 1; }
    else continue;
    // the shared face's middle and its two ends, in each piece's frame
    const lo = Math.max(P.mn[along], Q.mn[along]), hi = Math.min(P.mx[along], Q.mx[along]), mid = (Math.max(P.mn[A], Q.mn[A]) + Math.min(P.mx[A], Q.mx[A])) / 2;
    const pts = [lo + 0.002, (lo + hi) / 2, hi - 0.002].map(s => { const p = [0, 0, 0]; p[axis] = P.mx[axis]; p[along] = s; p[A] = mid; return p; });
    const la = pts.map(p => localOf(xf, np, a, p)), lb = pts.map(p => localOf(xf, np, b, p));
    const oa = [0, 0, 0], ob = [0, 0, 0];
    let open = -1;
    for (let f = 1; f < frames && open < 0; f++) for (let i = 0; i < 3; i++) {
      placeAt(xf, np, f, a, la[i], oa); placeAt(xf, np, f, b, lb[i], ob);
      if (Math.hypot(oa[0] - ob[0], oa[1] - ob[1], oa[2] - ob[2]) > OPEN) { open = f; break; }
    }
    has[a * 4 + sa] = 1; has[b * 4 + sa - 1] = 1;
    if (open < 0) continue;
    const t = frameTime(open);
    T[a * 4 + sa] = Math.min(T[a * 4 + sa], t); T[b * 4 + sa - 1] = Math.min(T[b * 4 + sa - 1], t);
    pairs.push({ a, b, f: open, t, axis, along, across: A, lo, hi, face: [Math.max(P.mn[A], Q.mn[A]), Math.min(P.mx[A], Q.mx[A])], at: P.mx[axis] });
  }
  // (a side with no brick beside it: once its piece has moved)
  for (let k = 0; k < np; k++) {
    if (has[k * 4] && has[k * 4 + 1] && has[k * 4 + 2] && has[k * 4 + 3]) continue;
    const c = [(box[k].mn[0] + box[k].mx[0]) / 2, (box[k].mn[1] + box[k].mx[1]) / 2, (box[k].mn[2] + box[k].mx[2]) / 2], l = localOf(xf, np, k, c), o = [0, 0, 0];
    let moved = -1;
    for (let f = 1; f < frames; f++) { placeAt(xf, np, f, k, l, o); if (Math.hypot(o[0] - c[0], o[1] - c[1], o[2] - c[2]) > MOVED) { moved = f; break; } }
    if (moved >= 0) for (let s = 0; s < 4; s++) if (!has[k * 4 + s]) T[k * 4 + s] = frameTime(moved);
  }
  const texture = new THREE.DataTexture(T, BW, Math.max(1, Math.ceil(np / BW)), THREE.RGBAFormat, THREE.FloatType);
  texture.magFilter = THREE.NearestFilter; texture.minFilter = THREE.NearestFilter; texture.generateMipmaps = false; texture.needsUpdate = true;
  return { texture, pairs, floor, has };
}

// whether a point's nearest joint has opened (TSL): the side its bb is least along. (Its piece's four times read in the
// vertex stage, the same at every vertex of a piece: the fragment stage has no texture binding to spare)
export function brokenAt(TSL, breaks, bb, uT) {
  const { attribute, int, ivec2, textureLoad, select, min, step, varying } = TSL;
  const id = int(attribute('pid', 'float')), Tb = varying(textureLoad(breaks.texture, ivec2(id.mod(BW), id.div(BW))), 'vBondsBreaks');
  const tb = select(bb.x.lessThan(min(bb.y, min(bb.z, bb.w))), Tb.x, select(bb.y.lessThan(min(bb.z, bb.w)), Tb.y, select(bb.z.lessThan(bb.w), Tb.z, Tb.w)));
  return step(tb, uT);
}

// mortar crumbs: a few from each opened joint (2 to 6, 2 to 9 mm, lognormal-ish; chosen from photographs of brick
// demolition), shaken loose within 40 ms of the joint opening, leaving either face of the wall at the joint's place with
// its piece's speed then and a little more outward, falling under gravity, bouncing once off the floor and stopping
// where they land again (the bounce: a fifth to two fifths of the speed down kept, upward, and half to three quarters of
// the speed along the floor; chosen for crumbly mortar on concrete)
export function crumbsMesh(THREE, TSL, breaks, xf, np, frameTime, frames, uT, env) {
  let s = 11; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const G = 9.81, spawn = [];
  for (const p of breaks.pairs) {
    const n = 2 + Math.floor(rnd() * 5 * Math.min(1, (p.hi - p.lo) / 0.1));
    const f0 = Math.min(frames - 2, p.f), dt = frameTime(f0 + 1) - frameTime(f0) || 1e-3;
    for (let i = 0; i < n; i++) {
      const front = rnd() < 0.5, w = [0, 0, 0];
      w[p.axis] = p.at; w[p.along] = p.lo + rnd() * (p.hi - p.lo); w[p.across] = front ? p.face[0] - 0.001 : p.face[1] + 0.001;
      // (its place and speed with piece a at the joint's opening)
      const l = localOf(xf, np, p.a, w), o0 = placeAt(xf, np, f0, p.a, l, [0, 0, 0]), o1 = placeAt(xf, np, f0 + 1, p.a, l, [0, 0, 0]);
      const v = [0, 1, 2].map(c => (o1[c] - o0[c]) / dt + (rnd() - 0.5) * 0.3);
      v[p.across] += (front ? -1 : 1) * (0.1 + rnd() * 0.3);
      const size = 0.002 * Math.exp(rnd() * 1.5), t0 = p.t + rnd() * 0.04;
      const y0 = o0[1] - breaks.floor - size * 0.4, tl = y0 > 0 ? (v[1] + Math.sqrt(v[1] * v[1] + 2 * G * y0)) / G : 0;
      let ax = [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5]; const al = Math.hypot(...ax) || 1; ax = ax.map(c => c / al);
      const e = 0.2 + rnd() * 0.2, f = 0.5 + rnd() * 0.25, vb = [v[0] * f, Math.max(0, -(v[1] - G * tl)) * e, v[2] * f], tb = 2 * vb[1] / G;
      spawn.push({ p: o0, v, t0, tl, vb, tb, size: [size * (0.7 + rnd() * 0.6), size * (0.5 + rnd() * 0.5), size * (0.7 + rnd() * 0.6)], ax, w: 20 + rnd() * 60 });
    }
  }
  const N = spawn.length; if (!N) return null;
  const base = new THREE.IcosahedronGeometry(0.5, 0), geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index; geo.setAttribute('position', base.getAttribute('position')); geo.setAttribute('normal', base.getAttribute('normal'));
  const a = new Float32Array(N * 4), b = new Float32Array(N * 4), c = new Float32Array(N * 4), d = new Float32Array(N * 3), e = new Float32Array(N * 4);
  // (each vector's first three components by index: a longer one, spread into its row, would run the last row past the
  // array's end, a RangeError before the page is ready; it is said once instead)
  if (spawn.some(q => [q.p, q.v, q.size, q.ax, q.vb].some(x => x.length !== 3))) console.warn('bonds: a crumb with a vector not of three components; its first three are used');
  const put = (arr, i, n, x, w) => { arr[i * n] = x[0]; arr[i * n + 1] = x[1]; arr[i * n + 2] = x[2]; if (n === 4) arr[i * n + 3] = w; };
  spawn.forEach((q, i) => { put(a, i, 4, q.p, q.t0); put(b, i, 4, q.v, q.tl); put(c, i, 4, q.size, q.w); put(d, i, 3, q.ax); put(e, i, 4, q.vb, q.tb); });
  const ia = (arr, k) => new THREE.InstancedBufferAttribute(arr, k);
  geo.instanceCount = N;
  const { instancedBufferAttribute, positionLocal, normalLocal, vec3, vec4, float, clamp, max, step, cross, dot, cos, sin, normalize, cameraViewMatrix, varying } = TSL;
  const A = instancedBufferAttribute(ia(a, 4)), B = instancedBufferAttribute(ia(b, 4)), C = instancedBufferAttribute(ia(c, 4)), D = instancedBufferAttribute(ia(d, 3)), Eb = instancedBufferAttribute(ia(e, 4));
  // (its flight to the floor, then its bounce: both from the page's time, so a scrub costs nothing)
  const tau = clamp(uT.sub(A.w), 0, B.w), tau2 = clamp(uT.sub(A.w).sub(B.w), 0, Eb.w), seen = step(A.w, uT);
  const rot = (v, k, th) => v.mul(cos(th)).add(cross(k, v).mul(sin(th))).add(k.mul(dot(k, v).mul(float(1).sub(cos(th)))));
  const th = C.w.mul(tau.add(tau2.mul(0.5))), at = A.xyz.add(B.xyz.mul(tau)).add(vec3(0, -0.5 * G, 0).mul(tau.mul(tau))).add(Eb.xyz.mul(tau2)).add(vec3(0, -0.5 * G, 0).mul(tau2.mul(tau2)));
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
  m.positionNode = at.add(rot(positionLocal.mul(C.xyz), D, th).mul(seen));
  m.normalNode = normalize(cameraViewMatrix.mul(vec4(varying(rot(normalLocal, D, th), 'vCrumbN'), 0)).xyz);
  // (broken lime mortar: a sandy mid grey, as the wall's joints read under the same light; chosen)
  m.colorNode = vec3(0.4, 0.38, 0.35);
  if (env) { m.envMap = env(m); m.envMapIntensity = 0.5; }
  const mesh = new THREE.Mesh(geo, m);
  mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = false;
  mesh.userData.crumbs = N;
  return mesh;
}
