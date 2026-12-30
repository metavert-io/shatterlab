// The burst test, a bottle of water, a single shot (baked): the head seals and lifts the bottle, water is pumped in until the
// wall bursts, its pieces fly on the water. From tools/glass/bake-bottle.mjs's data (data/glass/bottle/): the pieces' kept
// frames (rigid bodies), the water's cache (Daedala's liquid solver, drawn by daedala/solvers/liquid-surface), the cracks on
// the wall, the head's law (meta.head: web/src/glass/head.js). The contract's instance: group, duration, fps, pose(t), ball(t)
// (none: null), ballOut (null), events(t0, t1), warm, stats, dispose; press: null; and pressure, for the gauge:
//   { at(t) (Pa, gauge, the head's transducer), peak: { p, t } (the burst), max (Pa: the transducer's range, chosen 6 MPa),
//     t0 (the pump starts), t1 (the burst), rate: { value, unit } (MPa/s), source (one line) }   (t station-local, s)
//   bottleStation = { ids: ['bottle'], solver, create(ctx, params) }   (ctx.dataUrl: the bake's folder)
import { pieceTransforms, placeNodes, glassPieceMaterial, glassDust, glassSurfaceMap } from 'daedala/nodes/broken-glass';
import { glassEnvironment, loadGlassEnvironment, labMaterial } from './view.js';
import { shardTracks } from 'daedala/solvers/glass-shards';
import { headAt, pressureAt } from './head.js';
import { wallMid, wallExtra, wallInner, wallOutline, wallCells, latheProfile, LATHE } from './bottle-shape.js';
import { createCachePlayer, checkManifest, gunzip } from 'daedala/cache';
import { createLiquidSurface } from 'daedala/solvers/liquid-surface';
import { foamMesh } from './foam.js';
import { props as PROPS } from '../props/index.js';

const SOLVER = 'Glass bottle: the wall bursts at its hoop stress (the cracks forking from the origin at 1,510 m/s), the water in the liquid solver';
export const bottleStation = { ids: ['bottle'], solver: SOLVER, create: (ctx, params) => createBottle(ctx, params) };

const qrot = (q, v) => { const [x, y, z, w] = q, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]); return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx]; };
const conj = q => [-q[0], -q[1], -q[2], q[3]];

async function load(url) {
  const get = async f => { const r = await fetch(url + f); if (!r.ok) throw new Error(`${url}${f}: ${r.status}`); return r; };
  const meta = await (await get('meta.json')).json();
  const bufs = await Promise.all(['pieces.bin', 'times.bin', 'tracks.bin', 'poses.bin', 'lines.bin', 'spray.bin'].map(async f => (await get(f)).arrayBuffer()));
  const [P, Tm, PO, L, SP] = [0, 1, 3, 4, 5].map(j => new Float32Array(bufs[j])), TRb = new Int32Array(bufs[2]);
  const pieces = []; let k = 1;
  for (let i = 0; i < P[0]; i++) { const kind = P[k], n = P[k + 1]; k += 2; const poly = Array.from(P.subarray(k, k + 2 * n)); k += 2 * n; const times = Array.from(P.subarray(k, k + n)); k += n; pieces.push({ kind, poly, times, born: 0, died: Infinity }); }
  for (const [i, t] of meta.died ?? []) pieces[i].died = t;   // (out of the studio)
  // the kept frames: per piece its records' frames and poses (p, q); the first, at the start, is where it stands in the bottle
  const tracks = [], rest = []; let r = 1, q = 0;
  for (let i = 0; i < TRb[0]; i++) { const n = TRb[r++], f = Array.from(TRb.subarray(r, r + n)); r += n; const p = PO.slice(q, q + n * 7); q += n * 7; tracks.push({ f, p }); rest.push({ p: [p[0], p[1], p[2]], q: [p[3], p[4], p[5], p[6]] }); }
  const lines = []; k = 0; while (k < L.length) { const n = L[k]; lines.push(Array.from(L.subarray(k + 1, k + 1 + 3 * n))); k += 1 + 3 * n; }
  const spray = []; for (let j = 0; j < SP.length; j += 8) spray.push({ p: [SP[j], SP[j + 1], SP[j + 2]], v: [SP[j + 3], SP[j + 4], SP[j + 5]], t: SP[j + 6], size: SP[j + 7] });
  return { meta, pieces, rest, player: shardTracks(pieces, tracks, Tm), lines, spray };
}

// the water's caches fetched and unpacked once, under the loading bar, and held: { ready, load(file) } for a player. Played
// from the network, each cache fetched a chunk and unpacked it on the page at every chunk boundary in the shot, and four at
// the cut into it (the page's warm poses the run at its end last, and the player lets the chunks behind it go); held, the
// tour fetches and unpacks nothing (44 MB held: the water's 20 MB and the whitewater's 24, unpacked)
function heldCache(url) {
  const get = async f => { const r = await fetch(url + f); if (!r.ok) throw new Error(`${url}${f}: ${r.status}`); return r.arrayBuffer(); };
  const files = new Map();
  const ready = (async () => {
    const raw = await get('cache.json'), M = JSON.parse(new TextDecoder().decode(new Uint8Array(raw))), need = checkManifest(M);
    files.set('cache.json', Promise.resolve(raw));
    await Promise.all(M.chunks.map((c, k) => { const p = get(c.file).then(b => gunzip(b, need[k])).then(u => (u.byteOffset === 0 && u.byteLength === u.buffer.byteLength ? u.buffer : u.slice().buffer)); files.set(c.file, p); return p; }));
  })();
  return { ready, load: file => files.get(file) ?? get(file) };
}

// one mesh for every piece of the bottle, each in its own frame (its rest pose: its first kept frame)
function bottleGeometry(THREE, { meta, pieces, rest: restOf }) {
  const sh = meta.shape, base = meta.base, Rm = sh.Rm, t = sh.wall, yMid = wallMid(sh);
  const pos = [], nor = [], pid = [], edge = [], path = [], tE = [], puv = [];
  const put = (i, p, n, e, pa, te) => { pos.push(...p); nor.push(...n); pid.push(i); edge.push(e); path.push(pa); tE.push(te); };
  const wallPoint = (u, v, r) => { const th = u / Rm; return [base[0] + r * Math.sin(th), base[1] + yMid + v, base[2] + r * Math.cos(th)]; };
  const radial = u => { const th = u / Rm; return [Math.sin(th), 0, Math.cos(th)]; };
  // (the glass's thickness varies round the bottle and up it, heavier toward the heel: bottle-shape.js)
  const extra = (u, v) => wallExtra(sh, u, v), inner = (u, v) => wallInner(sh, u, v);
  pieces.forEach((pc, i) => {
    const rest = restOf[i]; if (!rest) return;
    const toLocal = w => qrot(conj(rest.q), [w[0] - rest.p[0], w[1] - rest.p[1], w[2] - rest.p[2]]), dirLocal = d => qrot(conj(rest.q), d);
    // (each vertex also where it lies on the bottle unrolled, metres round and up it: the glass's film is read there)
    const putW = (w, n, e, pa, te, u, v) => { put(i, toLocal(w), n, e, pa, te); puv.push(u, v); };
    if (pc.kind === 0) {
      const { n, area, idx, shape, tris } = wallOutline(THREE, pc.poly), pw = Math.max(Math.sqrt(Math.abs(area) / 2) * 2, t);
      for (const T0 of tris) wallCells(T0, (i2, j2, cell) => {
        for (const T of cell) {
          for (const q of T) putW(wallPoint(q[0], q[1], Rm + t / 2), dirLocal(radial(q[0])), 0, t + extra(q[0], q[1]), 0, q[0], yMid + q[1]);           // outside
          for (const q of [T[0], T[2], T[1]]) putW(wallPoint(q[0], q[1], inner(q[0], q[1])), dirLocal(radial(q[0]).map(x => -x)), 0, t + extra(q[0], q[1]), 0, q[0], yMid + q[1]);   // inside
        }
      });
      // the broken edges: quads through the wall along the outline, cut to follow the curve, shown once their crack is there
      for (let k = 0; k < n; k++) {
        const j = (k + 1) % n, a = shape[k], b = shape[j], ta = pc.times[idx(k)], tb = pc.times[idx(j)], m = Math.max(1, Math.ceil(a.distanceTo(b) / 0.004));
        for (let s = 0; s < m; s++) {
          const u0 = a.x + (b.x - a.x) * s / m, v0 = a.y + (b.y - a.y) * s / m, u1 = a.x + (b.x - a.x) * (s + 1) / m, v1 = a.y + (b.y - a.y) * (s + 1) / m;
          const t0 = ta + (tb - ta) * s / m, t1 = ta + (tb - ta) * (s + 1) / m;
          const o0 = wallPoint(u0, v0, Rm + t / 2), o1 = wallPoint(u1, v1, Rm + t / 2), i0 = wallPoint(u0, v0, inner(u0, v0)), i1 = wallPoint(u1, v1, inner(u1, v1));
          const e1 = [o1[0] - o0[0], o1[1] - o0[1], o1[2] - o0[2]], e2 = [i0[0] - o0[0], i0[1] - o0[1], i0[2] - o0[2]];
          let nn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]; const l = Math.hypot(...nn) || 1; nn = dirLocal(nn.map(x => -x / l));
          for (const [w, te, u, v] of [[o0, t0, u0, v0], [i0, t0, u0, v0], [i1, t1, u1, v1], [o0, t0, u0, v0], [i1, t1, u1, v1], [o1, t1, u1, v1]]) putW(w, nn, 1, pw, te, u, yMid + v);
        }
      }
    } else {
      // the base (a thick disc with its heel) or the shoulder and neck: surfaces of revolution, whole (bottle-shape.js)
      const prof = latheProfile(sh, pc.kind);
      const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), LATHE).toNonIndexed();
      const Pp = g.getAttribute('position'), Nn = g.getAttribute('normal'), Uu = g.getAttribute('uv'), round = 2 * Math.PI * Rm;
      for (let k = 0; k < Pp.count; k++) putW([base[0] + Pp.getX(k), base[1] + Pp.getY(k), base[2] + Pp.getZ(k)], dirLocal([Nn.getX(k), Nn.getY(k), Nn.getZ(k)]), 0, pc.kind === 1 ? 0.02 : 0.006, 0, Uu.getX(k) * round, Pp.getY(k));
      g.dispose();
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
  geo.setAttribute('pid', new THREE.BufferAttribute(new Float32Array(pid), 1));
  geo.setAttribute('edge', new THREE.BufferAttribute(new Float32Array(edge), 1));
  geo.setAttribute('path', new THREE.BufferAttribute(new Float32Array(path), 1));
  geo.setAttribute('tEdge', new THREE.BufferAttribute(new Float32Array(tE), 1));
  geo.setAttribute('puv', new THREE.BufferAttribute(new Float32Array(puv), 2));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(...base), 10);
  return geo;
}

// the cracks drawn on the wall's outside as they run: each a fine ribbon (0.3 mm) on the glass, dark where it faces the
// dark and catching the light at a slant (a crack's faces are mirrors), until the pieces part. Each half of a ribbon rides
// on the piece on its side of the crack (kept in that piece's own frame, placed by the pieces' transforms): a crack is
// where two pieces meet, and it opens as they part. (Drawn where the wall was, it stayed behind as the pieces moved out
// from under it, 0.3 mm in the frame after the front had passed, and the glass covered it: the cracks showed for one
// frame and were gone the next.)
function crackMesh(THREE, TSL, { meta, lines, pieces, rest: restOf }, uTime, transforms) {
  const { attribute, varying, float, vec3, Fn, If, Discard, smoothstep, mix, abs, dot, normalize, positionWorld, cameraPosition, pow } = TSL;
  const sh = meta.shape, base = meta.base, Rm = sh.Rm, W = 2 * Math.PI * Rm, yMid = sh.baseT + 0.002 + sh.Hwall / 2, r = sh.R + 0.00015, w = 0.00015;
  const at = (u, v) => { const th = u / Rm; return [base[0] + r * Math.sin(th), base[1] + yMid + v, base[2] + r * Math.cos(th)]; };
  // (the piece a point of the wall unrolled lies in: the wall's pieces by their outlines, else the shoulder and neck above
  // the wall or the base below it; -1 for none)
  const rest = new Map(restOf.map((r, i) => [i, r]));
  const wall = [], neck = pieces.findIndex(pc => pc.kind === 2), foot = pieces.findIndex(pc => pc.kind === 1);
  pieces.forEach((pc, i) => { if (pc.kind !== 0 || !rest.has(i)) return; const P = pc.poly; let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (let k = 0; k < P.length; k += 2) { a = Math.min(a, P[k]); c = Math.max(c, P[k]); b = Math.min(b, P[k + 1]); d = Math.max(d, P[k + 1]); } wall.push({ i, P, box: [a, b, c, d] }); });
  const inside = (P, x, y) => { let c = false; for (let i = 0, n = P.length / 2, j = n - 1; i < n; j = i++) { const xi = P[i * 2], yi = P[i * 2 + 1], xj = P[j * 2], yj = P[j * 2 + 1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
  const pieceAt = (u, v) => {
    for (const x of [u, u - W, u + W]) for (const q of wall) { const B = q.box; if (x >= B[0] && x <= B[2] && v >= B[1] && v <= B[3] && inside(q.P, x, v)) return q.i; }
    return v > 0 ? (rest.has(neck) ? neck : -1) : (rest.has(foot) ? foot : -1);
  };
  const P = [], TA = [], N = [], PID = [];
  const put = (i, q, n, t) => { const R0 = rest.get(i), cq = conj(R0.q); P.push(...qrot(cq, [q[0] - R0.p[0], q[1] - R0.p[1], q[2] - R0.p[2]])); N.push(...qrot(cq, n)); TA.push(t); PID.push(i); };
  for (const l of lines) for (let k = 1; k < l.length / 3; k++) {
    const u0 = l[k * 3 - 3], v0 = l[k * 3 - 2], t0 = l[k * 3 - 1], u1 = l[k * 3], v1 = l[k * 3 + 1], t1 = l[k * 3 + 2], L = Math.hypot(u1 - u0, v1 - v0) || 1, nu = -(v1 - v0) / L, nv = (u1 - u0) / L;
    const th = (u0 + u1) / 2 / Rm, n = [Math.sin(th), 0, Math.cos(th)], um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
    // (either half on the piece 0.5 mm off the crack on its side)
    for (const sgn of [1, -1]) {
      const i = pieceAt(um + sgn * nu * 0.0005, vm + sgn * nv * 0.0005); if (i < 0) continue;
      const a = at(u0, v0), b = at(u1, v1), c = at(u1 + sgn * nu * w, v1 + sgn * nv * w), d = at(u0 + sgn * nu * w, v0 + sgn * nv * w);
      for (const [q, t] of [[a, t0], [b, t1], [c, t1], [a, t0], [c, t1], [d, t0]]) put(i, q, n, t);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(N), 3));
  g.setAttribute('tA', new THREE.BufferAttribute(new Float32Array(TA), 1));
  g.setAttribute('pid', new THREE.BufferAttribute(new Float32Array(PID), 1));
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const place = placeNodes(transforms);
  m.positionNode = place.position;
  const tA = varying(attribute('tA', 'float')), gone = meta.tHit + 0.003;
  const nW = normalize(place.nW), facing = abs(dot(nW, normalize(cameraPosition.sub(positionWorld))));
  m.colorNode = Fn(() => { If(tA.greaterThan(uTime), () => { Discard(); }); return mix(vec3(0.03, 0.04, 0.04), vec3(0.9, 0.95, 1.0), pow(float(1).sub(facing), 4)); })();
  m.opacityNode = float(0.9).mul(float(1).sub(smoothstep(gone, gone + 0.002, uTime)));
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 11; mesh.name = 'bottle-cracks';
  return mesh;
}

// a plain sealing head from meta.head's sizes (head.js), for when the props do not draw one: its steel body, stem, skirt and
// the jaws' carrier, the two jaws, the gasket. -> { group, put(h) (headAt's state: the head's height, the gasket, the jaws) }
function standInHead(THREE, M, rubber) {
  const s = M.head.shape, [X, Z] = M.head.axis, steel = new THREE.MeshStandardNodeMaterial({ color: 0x9aa0a6, metalness: 1, roughness: 0.32 });
  const group = new THREE.Group(); group.name = 'bottle-head';
  const ring = (r0, r1, y0, y1, seg = 48) => { const g = new THREE.LatheGeometry([[r0, y0], [r1, y0], [r1, y1], [r0, y1], [r0, y0]].map(([r, y]) => new THREE.Vector2(r, y)), seg); return g; };
  const parts = [[ring(0.0001, s.R, 0, s.body), steel], [ring(0.0001, s.stem.r, s.body, s.body + s.stem.h, 32), steel], [ring(s.skirt.rIn, s.R, -s.carrier.bottom, 0), steel], [ring(s.carrier.rIn, s.R, -s.carrier.bottom, -s.jaws.bottom), steel]];
  for (const [g, m] of parts) { const o = new THREE.Mesh(g, m); o.castShadow = true; o.receiveShadow = true; group.add(o); }
  const jaws = [1, -1].map(side => {
    const sh = new THREE.Shape(); sh.absarc(0, 0, s.jaws.out, -Math.PI / 2, Math.PI / 2, false); sh.absarc(0, 0, s.jaws.r, Math.PI / 2, -Math.PI / 2, true);
    const g = new THREE.ExtrudeGeometry(sh, { depth: s.jaws.bottom - s.jaws.top, bevelEnabled: false, curveSegments: 24 }).rotateX(Math.PI / 2).translate(0, -s.jaws.top, 0);
    if (side < 0) g.rotateY(Math.PI);
    const o = new THREE.Mesh(g, steel); o.castShadow = true; o.receiveShadow = true; group.add(o); return { o, side };
  });
  const gasket = new THREE.Mesh(ring(s.gasket.port, s.gasket.r, -1, 0, 40), rubber); gasket.castShadow = true; group.add(gasket);
  return { group, put(h) { group.position.set(X, h.y, Z); gasket.scale.set(1, h.gasket, 1); for (const { o, side } of jaws) o.position.set(side * s.jaws.open * (1 - h.jaw), 0, 0); } };
}

export function createBottle(ctx, params = {}) {
  const { THREE, TSL } = ctx;
  let data = null, player = null, water = null, white = null, split = null, surface = null, transforms = null, lastMs = 0, lastT = NaN, bp = null, stand = null;
  const uTime = TSL.uniform(0), uAfter = TSL.uniform(0), uLift = TSL.uniform(0), P = [0, 0, 0], Q = [0, 0, 0, 1];   // (uAfter: 1 once the wall has burst)
  // the water's pressure as the head's transducer reads it (head.js: 0 until the pump starts, rising at the test's rate to
  // the burst, then gone in a tenth of a millisecond), for the gauge
  const clampT = t => Math.min(Math.max(t, 0), inst.duration);
  const pressure = { at: t => (data ? pressureAt(data.meta.head, clampT(t)) : 0), peak: null, max: 6e6, t0: 0, t1: 0, rate: { value: 1, unit: 'MPa/s' }, source: '' };
  const inst = {
    group: new THREE.Group(), duration: 6.2, fps: 4000, ballOut: null, press: null, pressure,
    pose(t) {
      if (!data) return;
      // (the water's cache fetches its chunks ahead and its surface is drawn in screen space: both every frame; it is laid
      // in the bottle as it hangs at the burst, and drawn as far below that as the bottle is before the lift)
      const M = data.meta, tt = clampT(t), h = headAt(M.head, tt), tw = Math.max(0, tt - M.tHit);
      uLift.value = tt < M.tHit ? h.lift - M.head.hang : 0;
      water.update(tw); white?.update(tw); uAfter.value = t > M.tHit ? 1 : 0;
      if (split && water.frame >= 0) ctx.renderer.compute(split);
      surface?.update(ctx.camera);
      if (t === lastT) return;
      lastT = t;
      const t0 = performance.now();
      uTime.value = tt;
      let changed = 0;
      const n = data.pieces.length;
      for (let i = 0; i < n; i++) { const r = player.poseIf(i, tt, P, Q); if (r === 1) { transforms.set(i, P, Q, 1); changed++; } else if (r === 0) { transforms.hide(i); changed++; } }
      if (changed) transforms.update();
      // the head on the crosshead (the props' frame: put(the crosshead's underside, the head's state)); the stand-in head's
      // parts where the law puts them
      bp.put(h.y + M.head.shape.body + M.head.shape.stem.h, h, pressureAt(M.head, tt));
      stand?.put(h);
      lastMs = performance.now() - t0;
    },
    ball: () => null,
    events(t0, t1) { const lo = Math.min(t0, t1), hi = Math.max(t0, t1); return (data?.meta.events ?? []).filter(e => e.t >= lo && e.t < hi); },
    async warm(renderer, camera) {
      await loadGlassEnvironment(ctx);   // (the lab's photographed studio, for the glass, before it is made)
      if (!data) {
        data = await load(ctx.dataUrl);
        const M = data.meta; inst.duration = M.duration; inst.fps = M.fps;
        Object.assign(pressure, { peak: { p: M.head.pBurst, t: M.tHit }, t0: M.head.tPump, t1: M.tHit, rate: { value: M.head.rate / 1e6, unit: 'MPa/s' }, source: `burst at ${(M.head.pBurst / 1e6).toFixed(2)} MPa: the hoop stress p r / t reaches the glass's strength, ${(M.checks.strength / 1e6).toFixed(0)} MPa` });
        player = data.player;
        transforms = pieceTransforms(THREE, data.pieces.length);
        const env = glassEnvironment(ctx);   // (the page's photographed studio when it gives one)
        // (the bottle as handled: prints and smudges where it was held, and a little dust, as the panes carry; its own part of
        // the map, read round the bottle unrolled)
        // (a map of its own, one turn of the bottle across, so it closes round it without a seam; fewer prints on it)
        const film = ctx.plainGlass ? null : { map: glassSurfaceMap(THREE, { size: 1024, extent: 2 * Math.PI * M.shape.Rm, seed: 11, prints: 4 }), strength: ctx.surfaceStrength ?? 1, offset: [0, 0] };
        const mat = glassPieceMaterial(THREE, { transforms, thickness: M.shape.wall, time: uTime, env, tint: [0.92, 1.0, 0.95], fracture: false, surface: film });
        // (the glass and the water reflect the lab round the bay, STAGE's probe nearest it, once the page has captured it)
        const probes = ctx.ownStudio ? null : ctx.probes, at = { at: M.base };
        probes?.apply(mat, at);
        const mesh = new THREE.Mesh(bottleGeometry(THREE, data), mat); mesh.frustumCulled = false; mesh.name = 'bottle-glass';
        mesh.renderOrder = 10;   // (after the water, so the water inside shows through the glass)
        inst.group.add(mesh, crackMesh(THREE, TSL, data, uTime, transforms));
        // the drip tray (the frame round it is the props' own: props/bottlepress.js)
        // (black rubber reflects about 3 % of the light (carbon-black filled; measured reflectances of black rubber 2 to 5 %),
        // with a little sheen: chosen within that, 0x303032 (3 % linear) and roughness 0.85; at 0x0c0c0d it was 0.4 %,
        // darker than any rubber, and the tray read as a hole)
        const rubber = new THREE.MeshStandardNodeMaterial({ color: 0x303032, metalness: 0, roughness: 0.85 });
        // (photographed: a rubber track's granules on the drip tray, under this colour; as above when the map was not fetched)
        await labMaterial(ctx, rubber, 'glass-rubber', { repeat: [4, 4], colorMap: false, roughnessMap: false });
        // the frame: its table, pillars, head and cylinder, and the crosshead that carries the sealing head (put in pose), the
        // probe nearest it on its chrome; the sealing head itself the props' when they draw it (sealingHead), else a plain
        // one here from meta.head's sizes
        bp = PROPS.bottlePress.create(THREE, { meta: M, maps: {}, probes });
        if (!bp.sealingHead) { stand = standInHead(THREE, M, rubber); inst.group.add(stand.group); }
        // the drip tray's rim on the table (the water's walls)
        const tr = M.press.tray ?? [1.2, 0.03, 1.2], rim = [];
        const trayFloor = new THREE.Mesh(new THREE.BoxGeometry(tr[0], 0.001, tr[2]), rubber); trayFloor.position.set(M.base[0], M.base[1] - 0.0004, M.base[2]); rim.push(trayFloor);   // (the tray's rubber floor, a millimetre: the water stands on the table's top)
        for (const [sx, sz, w, d] of [[0, -1, tr[0], 0.012], [0, 1, tr[0], 0.012], [-1, 0, 0.012, tr[2]], [1, 0, 0.012, tr[2]]]) { const r = new THREE.Mesh(new THREE.BoxGeometry(w, tr[1], d), rubber); r.position.set(M.base[0] + sx * tr[0] / 2, M.base[1] + tr[1] / 2, M.base[2] + sz * tr[2] / 2); rim.push(r); }
        for (const o of rim) { o.castShadow = true; o.receiveShadow = true; }
        inst.group.add(bp.group, ...rim);
        // the spray through the cracks: specks on exact drag-and-fall paths (drops: little drag, tau 0.6 s)
        const drops = glassDust(THREE, { count: data.spray.length, time: uTime, lit: true, drop: true, tau: 0.6, floor: M.base[1] });
        drops.emit(data.spray); drops.mesh.name = 'bottle-spray'; inst.group.add(drops.mesh);
        // the water
        const heldW = heldCache(ctx.dataUrl + 'water/'), heldF = heldCache(ctx.dataUrl + 'water/whitewater/');
        heldF.ready.catch(() => {});   // (no whitewater: none drawn, below)
        await heldW.ready;
        water = createCachePlayer(renderer, { url: ctx.dataUrl + 'water/', load: heldW.load, loop: false, ahead: 3 });
        await water.ready;
        if (params.particles) {
          // (the water's particles themselves, for looking at the run)
          const { Fn, vec3, vec4, uv, cameraViewMatrix, cameraProjectionMatrix } = TSL;
          const pa = water.buffers.pos.toAttribute(), pm = new THREE.MeshBasicNodeMaterial(), r = M.dx * 0.3;
          pm.vertexNode = Fn(() => { const vc = cameraViewMatrix.mul(vec4(pa.xyz, 1)).xyz, q = uv().mul(2).sub(1); return pa.w.greaterThan(0.5).select(cameraProjectionMatrix.mul(vec4(vc.add(vec3(q.mul(r), 0)), 1)), vec4(0, 0, -2, 1)); })();
          pm.colorNode = vec3(0.2, 0.5, 1.0);
          const sp = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), pm); sp.count = water.NP; sp.frustumCulled = false; inst.group.add(sp);
        }
        // the whitewater the burst makes (the bake's: spray, foam and bubbles by the solver's potentials), drawn crisp (foam.js)
        // (a drop is in the air: water spread thin on the table is the puddle's, and the top of the water at rest in the
        // neck the body's, however few their neighbours)
        const TS = TSL, DROP = 0.33, AIR = M.base[1] + M.dx * 0.5, FLY = 0.3;   // (and moving, m/s, after the burst)
        try { await heldF.ready; white = createCachePlayer(renderer, { url: ctx.dataUrl + 'water/whitewater/', load: heldF.load, loop: false, ahead: 3 }); await white.ready; } catch { white = null; }
        // the water's body and its drops: a particle with under a third of a full neighbourhood round it (the bake's dens),
        // off the table and flying, is a drop on its own, drawn as one; the surface is made from the rest
        const hasDens = (water.manifest.attributes ?? []).some(a => a.name === 'dens');
        let bodySrc = water;
        if (hasDens) {
          const body = TS.instancedArray(water.NP, 'vec4'), P = water.buffers.pos, E = water.buffers.extra, V = water.buffers.vel;
          split = TS.Fn(() => { const i = TS.instanceIndex, p = P.element(i); body.element(i).assign(TS.vec4(p.xyz.add(TS.vec3(0, uLift, 0)), TS.select(E.element(i).x.lessThan(DROP).and(p.y.greaterThan(AIR)).and(TS.length(V.element(i).xyz).greaterThan(FLY)).and(uAfter.greaterThan(0.5)), TS.float(0), p.w))); })().compute(water.NP);
          bodySrc = { NP: water.NP, dx: water.dx, buffers: { pos: body, vel: water.buffers.vel } };
          // a drop: the particle's own water as a sphere (its volume, (dx/2)^3: 5.6 mm across at the bake's dx), mirror-smooth,
          // showing what is behind it bent (a ball lens) and the lights in its surface
          const pa = P.toAttribute(), ea = E.toAttribute(), rD = Math.cbrt(3 / (4 * Math.PI)) * (M.dx / 2);
          const dm = new THREE.MeshStandardNodeMaterial({ color: 0x000000, metalness: 0, roughness: 0.04, transparent: true });
          const isDrop = pa.w.greaterThan(0.5).and(ea.x.lessThan(DROP)).and(pa.y.greaterThan(AIR)).and(TS.length(V.toAttribute().xyz).greaterThan(FLY)).and(uAfter.greaterThan(0.5));
          dm.positionNode = TS.positionLocal.mul(TS.select(isDrop, TS.float(rD), TS.float(0))).add(pa.xyz);
          const fres = TS.pow(TS.float(1).sub(TS.abs(TS.normalView.z)), 5).mul(0.98).add(0.02);
          // (toward its rim a drop bends what it shows from far round it, and the rim itself is dark: a glass bead's look)
          dm.emissiveNode = TS.viewportSharedTexture(TS.screenUV.add(TS.normalView.xy.mul(-0.035))).rgb.mul(0.85).mul(TS.float(1).sub(fres)).mul(TS.smoothstep(0.15, 0.75, TS.abs(TS.normalView.z)).mul(0.8).add(0.1));
          if (env) { dm.envMap = env; dm.envMapIntensity = 1; }
          probes?.apply(dm, at);
          const drops = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), dm); drops.count = water.NP; drops.frustumCulled = false; drops.name = 'bottle-drops'; drops.renderOrder = 6;
          inst.group.add(drops);
        }
        // (clear water: pure water's measured absorption, 0.34, 0.057 and 0.009 per metre at 650, 550 and 450 nm (Pope and
        // Fry 1997), nearly nothing through a bottle's width; next to no scattering of its own)
        // (the whitewater drawn on its own, crisp, foam.js: not as the surface's foam, which its smoothing blurs to blobs)
        // (the water drawn at its own height, not its particles' spheres': spread out on the tray it is a layer one or two
        // particles deep, and the spheres stood twice that proud of the tray (sink); there it is a film as flat as the tray
        // (floor: within 1.2 dx of it), not the bumps the spheres leave; its outline a smooth curve a particle's size round,
        // coming down to the tray in a rounded lip (edge); what is behind a body of water bent as a lens bends it, the
        // strength chosen from photographs of splashes (refraction 0.4, counting at most 6 cm of water, the bottle's width))
        surface = createLiquidSurface(renderer, bodySrc, { radius: M.dx * 0.8, smooth: M.dx * 3, scale: 0.75, absorption: [0.34, 0.057, 0.009], color: [0.004, 0.005, 0.006], refraction: 0.4, refractionDepth: 0.06, roughness: 0.03, sink: 'auto', edge: { width: M.dx }, floor: { y: M.base[1], depth: M.dx * 1.2 } });
        surface.mesh.renderOrder = 5; inst.group.add(surface.mesh); probes?.apply(surface.mesh.material, at);
        if (white) { const ww = foamMesh(THREE, TSL, white); ww.renderOrder = 6; inst.group.add(ww); probes?.apply(ww.material, at); }
        inst.pose(0);
      }
      await renderer.compileAsync(inst.group, camera, ctx.scene);
    },
    stats() { return { ms: lastMs, pieces: data ? data.pieces.length : 0, particles: water?.NP ?? 0, triangles: 0 }; },
    dispose() { inst.group.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); transforms?.texture.dispose(); },
  };
  return inst;
}
