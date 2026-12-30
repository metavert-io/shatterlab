// The brick wall station (README "The contract"): baked (pose(t) from tools/bonds/bake-wall.mjs's frames) or live (step(dt):
// web/src/bonds/wall-sim.js in the page, the bonds softened so it can step at 40 us). Every piece (a brick's half or
// Voronoi piece, its mortar drawn from its distance to the brick's box) is in one mesh, placed by its centre and rotation
// from a transforms texture (pieces.js). Photographed when BONDS's Poly Haven sets were fetched (textures.js; bakes with
// meta.geoVersion 2 carry each vertex's place on its brick's face), else drawn as before.
import { createWallSim, WALL_SOLVER } from './wall-sim.js';
import { buildWall, pieceTriangles, wallBounds } from './wall-build.js';
import { AMBIENT, studioEnv, warmStudio } from './look.js';
import { pieceTransforms, placeNodes, mergePieces } from './pieces.js';
import { chipPieces, chipLocal } from './chips.js';
import { bondsTextures, cellOf } from './textures.js';
import { trackAt } from '../shared/track.js';
import { MASONRY } from 'daedala/solvers/bonds';
import { jointBreaks, brokenAt, crumbsMesh } from './joints.js';

export { WALL_SOLVER };
const LIVE_DT = 4e-5, LIVE_SOFTEN = 64;   // (5 us is the bonds' own stable step: 64 times softer allows 8 times longer)

function wallMaterial(THREE, TSL, joint, transforms, T = {}, lengthAxis = 2, cracks = false, breaks = null) {
  if (T.brick) return texturedWallMaterial(THREE, TSL, joint, transforms, T, lengthAxis, cracks, breaks);
  const { attribute, vec3, float, min, mix, smoothstep, fract, sin } = TSL;
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.88, metalness: 0 });
  const bb = attribute('bb', 'vec4'), fresh = attribute('fresh', 'float'), tint = attribute('tint', 'float'), onJoint = attribute('joint', 'float'), isSteel = attribute('steel', 'float');
  const d = min(min(bb.x, bb.y), min(bb.z, bb.w)), h = float(joint * 0.5);
  const mortar = TSL.max(float(1).sub(smoothstep(h.sub(0.0007), h.add(0.0007), d)), onJoint);
  const grain = fract(sin(TSL.positionLocal.x.mul(913.1).add(TSL.positionLocal.y.mul(577.3)).add(TSL.positionLocal.z.mul(331.7))).mul(43758.5)).mul(0.08);
  const brick = vec3(0.52, 0.22, 0.15).mul(tint.mul(0.35).add(0.8)).add(grain.mul(0.4));
  const mortarC = vec3(0.6, 0.58, 0.54).add(grain.mul(0.5)), freshC = vec3(0.68, 0.38, 0.27).add(grain);
  const colour = mix(mix(mix(brick, mortarC, mortar), freshC, fresh.mul(float(1).sub(mortar))), vec3(0.16, 0.17, 0.19), isSteel);
  m.colorNode = colour;
  // (the room's bounce light: a face turned from the key, a wall's back, is still brick and mortar, not black)
  m.emissiveNode = colour.mul(AMBIENT);
  m.envMap = studioEnv(THREE, m);
  // every piece placed from the transforms texture: one mesh, one draw (and one for its shadow)
  const place = placeNodes(TSL, transforms);
  m.positionNode = place.position; m.normalNode = place.normalView;
  m.roughnessNode = mix(mix(float(0.86), float(0.95), mortar), float(0.4), isSteel);
  m.metalnessNode = isSteel.mul(0.8);
  return m;
}

// The photographed wall (textures.js: Poly Haven's CC0 sets). A brick's faces take one whole brick of the photograph
// (brick-cells.json, the cell cellOf gives the brick: by its number, mirrored by its hash), so no two neighbours repeat: a
// front or back the whole photographed brick, an end its first 100 mm, a top or bottom the whole one across it. The mortar
// is ours: its band within half a joint of the brick's box (bb) and a joint's own faces once exposed, the mortar set across
// each face in 3D (its rest place); a face a brick broke along shows the fired clay's inside, the red-sand set across it in
// 3D warmed to a fresh break's orange. Each normal map is turned into its face's frame (u along tan, v up the face or across
// the wall on a top) and with its piece. Steel (a racked wall's beams) as before.
const [BRICK_L, , BRICK_H] = MASONRY.brick;
// cracks: a wall whose bricks stay in it (a racked wall), so a joint's own face is only ever seen inside an opened joint:
// drawn in the crack's shadow (a slit a few millimetres wide and 100 mm deep takes almost no light), and the mortar on the
// faces its fresh light grey, so a stepped crack reads dark through the joints.
function texturedWallMaterial(THREE, TSL, joint, transforms, T, lengthAxis = 2, cracks = false, breaks = null) {
  const { attribute, vec2, vec3, float, int, ivec2, mix, min, max, clamp, floor, texture, textureLoad, normalize, abs, step, select, smoothstep, dot } = TSL;
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.88, metalness: 0 });
  // (the per-vertex extras packed four to a varying: a pipeline passes at most 16 from the vertex stage to the fragment)
  const { vec4, varying } = TSL;
  // (the pieces' chipped corners and spalled arrises, whole until each chip comes away: chips.js)
  const cl = breaks?.chipped ? chipLocal(TSL, breaks.uT) : null;
  const pk = varying(vec4(cl ? cl.fresh : attribute('fresh', 'float'), attribute('cell', 'float'), attribute('joint', 'float'), attribute('steel', 'float')), 'vBondsPk');
  const fresh = pk.x, cell = pk.y, onJoint = pk.z, isSteel = pk.w;
  const uvs = varying(vec4(attribute('buv', 'vec2'), attribute('fsz', 'vec2')), 'vBondsUv');
  const bb = attribute('bb', 'vec4'), buv = uvs.xy, fsz = uvs.zw, rest = attribute('rest', 'vec3'), tanL = attribute('tan', 'vec3');
  const nL = cl ? varying(cl.normal, 'vBondsNL') : TSL.normalLocal, one = float(1);
  // the mortar: within half a joint of the brick's box on the wall's faces, and a joint's own faces; a brick's arris (the
  // 4 mm beside a joint) a little darker, the joint's shadow on a rounded edge
  // (the mortar's line ragged by a millimetre or so, as a pointed joint is, not ruled; chosen)
  const h = float(joint * 0.5), d0 = min(min(bb.x, bb.y), min(bb.z, bb.w)), d = d0.add(TSL.mx_noise_float(rest.mul(190)).mul(0.0011)).add(TSL.mx_noise_float(rest.mul(37)).mul(0.0006));
  // (a joint's own face, once a brick comes away, keeps the mortar in patches, about a third of it: the brick's bed shows
  // between them; chosen from photographs of demolition rubble)
  const remnant = smoothstep(float(0.05), float(0.3), TSL.mx_noise_float(rest.mul(24)));
  // (a broken face, the bake's or a chip's, crosses the joint's band too: mortar there, the clay's inside within it)
  const bandM = one.sub(smoothstep(h.sub(0.0005), h.add(0.0005), d));
  const wM = mix(max(bandM, onJoint.mul(remnant)), bandM, fresh), wF = fresh.mul(one.sub(bandM));
  const brickFace = one.sub(onJoint).mul(one.sub(fresh)).mul(one.sub(isSteel)), arris = one.sub(smoothstep(h, h.add(0.004), d)).mul(brickFace);
  // the brick's arris rounded over its last 3 mm, and chipped here and there along it (where the noise is high within
  // 6 mm of the joint: the clay's inside shows, rougher; chosen from photographs of old wire-cut bricks)
  const round = one.sub(smoothstep(h, h.add(0.003), d)).mul(brickFace);
  const chip = smoothstep(0.38, 0.62, TSL.mx_noise_float(rest.mul(85))).mul(one.sub(smoothstep(h, h.add(0.006), d))).mul(brickFace).mul(step(h, d));
  // (a joint once it has opened (joints.js): its mortar crumbled at the break, not cut. In the band, where the noise and
  // nearness to the piece's edge say so, the mortar has fallen out in a ragged recess, darker and rougher; what stays is a
  // fresh break, a little paler. Sizes chosen from photographs of demolished brickwork)
  const broken = breaks ? brokenAt(TSL, breaks, bb, breaks.uT) : float(0);
  const band = one.sub(smoothstep(h.sub(0.0005), h.add(0.0005), d)).mul(one.sub(onJoint)).mul(one.sub(fresh)).mul(one.sub(isSteel));
  const q = TSL.mx_noise_float(rest.mul(150)).mul(0.6).add(TSL.mx_noise_float(rest.mul(45)).mul(0.4)).mul(0.5).add(0.5);
  const edge = one.sub(clamp(d0.div(h), 0, 1)), bite = smoothstep(0.55, 0.68, q.mul(0.7).add(edge.mul(0.55))).mul(band).mul(broken);
  // the brick's photographed brick: its cell (rounded: the attribute is a whole number, interpolated), mirror bits
  const c = floor(cell.add(0.5)), ci = floor(c.mul(0.25).add(0.01)), bits = c.sub(ci.mul(4)), mu = step(0.5, bits.sub(floor(bits.mul(0.5).add(0.01)).mul(2))), mv = step(1.5, bits);
  const R = textureLoad(T.cells.texture, ivec2(int(ci), int(0)));
  const g = clamp(buv.div(fsz), 0, 1), share = vec2(min(one, fsz.x.div(BRICK_L)), min(one, fsz.y.div(BRICK_H)));
  const uvB = mix(R.xy, R.zw, vec2(mix(g.x, one.sub(g.x), mu), mix(g.y, one.sub(g.y), mv)).mul(share));
  // the mortar and the clay across each face in 3D (tiles a metre: the mortar's sand at about 2, the clay's grain at 5)
  const planar = sc => { const p = rest.mul(sc), a = abs(nL); return select(a.x.greaterThan(0.5), p.zy, select(a.y.greaterThan(0.5), p.xz, p.xy)); };
  const sample = (set, uv, fb) => set ? { a: texture(set.map, uv).rgb, orm: texture(set.orm, uv).rgb, n: texture(set.normalMap, uv).xyz.mul(2).sub(1) } : fb;
  const flat = (a, r) => ({ a: vec3(...a), orm: vec3(1, r, 0), n: vec3(0, 0, 1) });
  const B0 = sample(T.brick, uvB), B = { ...B0, a: mix(vec3(0.31, 0.2, 0.17), B0.a, 0.85).mul(1.08) }, Mo = sample(T.mortar, planar(2.0), flat([0.6, 0.58, 0.54], 0.95)), Cl = sample(T.clay, planar(12.0), flat([0.68, 0.38, 0.27], 0.95));
  // (the fired clay's inside: the red sand's grain warmed to a fresh break's orange, speckled darker and lighter by the
  // gravel set's stones at a few millimetres, the grog and voids of a broken brick)
  const gl = T.broken ? TSL.dot(texture(T.broken.map, planar(6.0)).rgb, vec3(0.3, 0.59, 0.11)) : float(0.55);
  const speck = smoothstep(float(0.3), float(0.8), gl).mul(0.35).add(0.75).mul(TSL.mx_noise_float(rest.mul(60)).mul(0.15).add(1));
  // (a fresh break in fired clay: orange-red, a touch darker than the weathered face beside it and grainy, its grog in
  // specks. Chosen from Poly Haven's brick_gravel (CC0, photographed crushed brick: its lighter fragments sRGB about
  // 130 92 63, the median 87 59 43), taken a little redder: about sRGB 130 75 50 (linear 0.22 0.066 0.031) on average)
  const grain = TSL.mx_noise_float(rest.mul(160)).mul(0.12).add(1);
  const clayA = mix(Cl.a.mul(vec3(1.25, 0.72, 0.55)), vec3(0.23, 0.068, 0.032), 0.5).mul(speck).mul(grain).min(1);
  // (a racked wall's beams: steel painted dark grey, so the studio's softboxes do not whiten them)
  const slit = cracks ? onJoint.mul(one.sub(fresh)) : float(0), moA0 = cracks ? Mo.a.mul(1.25).add(0.08).min(1) : Mo.a.mul(0.92);
  const moA = mix(moA0, mix(moA0.mul(1.06).min(1), moA0.mul(0.38), bite), broken.mul(band));
  // (a brick's bed and ends, a joint's faces where the mortar let go: the clay body itself, a little duller than a break;
  // not the photographed face, whose pale weathering and lime bloom are only on the wall's faces)
  const brickA = mix(mix(B.a.mul(mix(one, float(0.86), arris)), clayA.mul(0.92), chip), clayA.mul(vec3(0.84, 0.8, 0.8)), onJoint);
  const colour = mix(mix(mix(mix(brickA, moA, wM), clayA, wF), vec3(0.02, 0.018, 0.017), slit), vec3(0.075, 0.08, 0.085), isSteel);
  m.colorNode = colour;
  m.roughnessNode = mix(mix(mix(mix(B.orm.y, float(0.95), chip), mix(Mo.orm.y, one, bite), wM), Cl.orm.y, wF), float(0.62), isSteel);
  m.metalnessNode = isSteel.mul(0.25);
  m.aoNode = mix(mix(mix(mix(B.orm.x.mul(mix(one, float(0.65), arris)), Mo.orm.x.mul(mix(float(0.7), float(0.3), bite)), wM), Cl.orm.x, wF), float(0.2), slit), one, isSteel);
  m.emissiveNode = colour.mul(AMBIENT);
  m.envMap = studioEnv(THREE, m);
  const place = placeNodes(TSL, transforms, cl?.position, cl?.normal);
  m.positionNode = place.position;
  // the normal maps in the face's frame at rest (mirrored with the cell), then turned with the piece
  const nTS = mix(mix(B.n.mul(vec3(mix(one, float(-1), mu), mix(one, float(-1), mv), one)), Mo.n, wM), Cl.n.mul(vec3(1.8, 1.8, 1)), wF);
  const across = lengthAxis === 2 ? vec3(1, 0, 0) : vec3(0, 0, 1), vAx = mix(vec3(0, 1, 0), across, step(0.5, abs(nL.y)));
  const tL = normalize(tanL), bL = normalize(vAx.sub(nL.mul(dot(nL, vAx)))), nMap = normalize(tL.mul(nTS.x).add(bL.mul(nTS.y)).add(nL.mul(nTS.z)));
  // (the rounded arris and the chips turn the normal toward the nearest joint: below, above, before or after along the wall)
  const Lv = lengthAxis === 2 ? vec3(0, 0, 1) : vec3(1, 0, 0);
  const side = select(bb.x.lessThan(min(bb.y, min(bb.z, bb.w))), vec3(0, -1, 0), select(bb.y.lessThan(min(bb.z, bb.w)), vec3(0, 1, 0), select(bb.z.lessThan(bb.w), Lv.negate(), Lv)));
  const nBent = normalize(nMap.add(side.mul(round.mul(0.9).add(chip.mul(0.7)))).add(TSL.mx_noise_vec3(rest.mul(150)).mul(bite.mul(0.7))));
  m.normalNode = mix(place.toView(normalize(place.rotate(nBent))), place.normalView, isSteel);
  return m;
}

// the wrecking ball: worn painted steel (the painted set: its paint, the bare steel where it wore, AO, roughness and
// metalness from its ORM); without the set, plain dark steel
function paintedSteel(THREE, P) {
  const m = new THREE.MeshStandardNodeMaterial(P ? { color: 0xffffff, metalness: 1, roughness: 1 } : { color: 0x4a4e55, metalness: 0.8, roughness: 0.4 });
  if (P) { m.map = P.map; m.normalMap = P.normalMap; m.roughnessMap = P.orm; m.metalnessMap = P.orm; m.aoMap = P.orm; }
  m.envMap = studioEnv(THREE, m);
  return m;
}
// its line: a six-strand steel wire rope (lay about 6.5 diameters), the strands' grooves drawn on the cylinder: dark and
// rough in a groove, bright on a strand's crown
function wireRope(THREE, TSL, length) {
  const { uv, float, fract, smoothstep, mix, vec3 } = TSL, d = 0.024, lay = 6.5 * d;
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 1, roughness: 0.4 });
  const len = Math.max(0.5, length), ph = fract(uv().x.mul(6).sub(uv().y.mul(len * 6 / lay)));
  const crown = smoothstep(float(0), float(0.25), ph).mul(smoothstep(float(1), float(0.75), ph));
  // (galvanised and greased: dull grey, darker in the grooves)
  m.colorNode = mix(vec3(0.06, 0.06, 0.065), vec3(0.3, 0.3, 0.31), crown);
  m.roughnessNode = mix(float(0.8), float(0.5), crown);
  m.envMap = studioEnv(THREE, m);
  return m;
}

// one mesh of every piece (pieces.js): each vertex knows its piece; per piece its tint
function piecesMesh(THREE, material, list) {
  const z = (g, k) => new Float32Array(g.fresh.length * k);
  const geo = mergePieces(THREE, list.map(g => ({ position: g.position, normal: g.normal, attrs: { bb: [g.bb, 4], fresh: [g.fresh, 1], joint: [g.joint ?? z(g, 1), 1], steel: [g.steel ?? z(g, 1), 1], buv: [g.buv ?? z(g, 2), 2], fsz: [g.fsz ?? z(g, 2).fill(1), 2], rest: [g.rest ?? z(g, 3), 3], tan: [g.tan ?? z(g, 3), 3], ...(list.chips ? { chip: [g.chip ?? z(g, 4), 4], chipN: [g.chipN ?? z(g, 4), 4] } : {}) }, consts: { tint: g.tint, cell: g.cell ?? 0 } })));
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
  return mesh;
}
const tintOf = brick => { let x = Math.sin(brick * 12.9898 + 4.1) * 43758.5453; return x - Math.floor(x); };

export function createWallStation(ctx, params = {}) {
  const { THREE, TSL, station: st, lab } = ctx, live = ctx.mode === 'live';
  const group = new THREE.Group();
  let meta = null, xf = null, ballT = null, mesh = null, tf = null, sim = null, acc = 0, lastMs = 0, np = 0, tris = 0, simT = 0;
  // live: the page's clock (the sim time it has asked for) and the events stamped with it, so a sim that falls behind a
  // slow-motion rate the page cannot keep still reports each event once, when the page shows it
  let seen = 0; const liveEvents = [];
  // baked frames: evenly at meta.fps, or at meta's own times (a long run: dense through the blow, sparser after)
  let times = null, wreck = null; const Y = new THREE.Vector3(0, 1, 0);
  const frameAt = t => {
    if (times) { let lo = 0, hi = times.length - 1; if (t <= times[0]) return [0, 0]; if (t >= times[hi]) return [hi - 1, 1]; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (times[m] <= t) lo = m; else hi = m; } return [lo, (t - times[lo]) / (times[hi] - times[lo])]; }
    const u = Math.min(meta.frames - 1, Math.max(0, t * meta.fps)), f = Math.min(meta.frames - 2, Math.floor(u)); return [f, u - f];
  };
  // (the material is made when the pieces are known: its transforms texture is sized for them)
  let material = null, tex = {}, crumbs = null;
  // (the page's time, for the joints' opening and the crumbs: joints.js)
  const uT = TSL.uniform(0);
  const inst = {
    group, duration: 0.6, fps: 1000, ballOut: null,
    pose(t) {
      if (!xf) return;
      const t0 = performance.now(), [f, a] = frameAt(t);
      uT.value = t;
      const D = tf.data;
      for (let k = 0; k < np; k++) {
        const i = (f * np + k) * 7, j = ((f + 1) * np + k) * 7, o = k * 8;
        D[o] = xf[i] + (xf[j] - xf[i]) * a; D[o + 1] = xf[i + 1] + (xf[j + 1] - xf[i + 1]) * a; D[o + 2] = xf[i + 2] + (xf[j + 2] - xf[i + 2]) * a;
        let qx = xf[i + 3], qy = xf[i + 4], qz = xf[i + 5], qw = xf[i + 6], rx = xf[j + 3], ry = xf[j + 4], rz = xf[j + 5], rw = xf[j + 6];
        if (qx * rx + qy * ry + qz * rz + qw * rw < 0) { rx = -rx; ry = -ry; rz = -rz; rw = -rw; }
        qx += (rx - qx) * a; qy += (ry - qy) * a; qz += (rz - qz) * a; qw += (rw - qw) * a;
        const l = Math.hypot(qx, qy, qz, qw) || 1; D[o + 4] = qx / l; D[o + 5] = qy / l; D[o + 6] = qz / l; D[o + 7] = qw / l;
      }
      tf.update();
      if (wreck) {
        const i = f * 6, j = (f + 1) * 6, p = [0, 1, 2].map(c => ballT[i + c] + (ballT[j + c] - ballT[i + c]) * a);
        wreck.ball.position.set(p[0], p[1], p[2]);
        const pv = meta.wrecking.pivot, d = [p[0] - pv[0], p[1] - pv[1], p[2] - pv[2]], len = Math.hypot(...d);
        wreck.line.position.set((p[0] + pv[0]) / 2, (p[1] + pv[1]) / 2, (p[2] + pv[2]) / 2); wreck.line.scale.set(1, len, 1);
        wreck.line.quaternion.setFromUnitVectors(Y, wreck.v.set(d[0] / len, d[1] / len, d[2] / len));
      }
      lastMs = performance.now() - t0;
    },
    step(dt) {
      if (!sim) return;
      const t0 = performance.now(), from = sim.t;
      acc += dt;
      // as many 40 us substeps as the time asked for, within about 6 ms of work a call (past that the page's clock goes
      // slower: by the time returned)
      while (acc >= LIVE_DT && performance.now() - t0 < 6) { sim.step(); acc -= LIVE_DT; }
      if (acc > LIVE_DT) acc = LIVE_DT;
      for (let k = 0; k < np; k++) { const { t, q } = sim.pose(k); tf.set(k, [t.x, t.y, t.z], [q.x, q.y, q.z, q.w]); }
      tf.update();
      simT = sim.t; inst.ballOut = sim.ballOut;
      while (seen < sim.events.length) liveEvents.push({ ...sim.events[seen++], t: (from + sim.t) / 2, simT: sim.events[seen - 1].t });   // (inside this step's window)
      lastMs = performance.now() - t0;
      return sim.t - from;
    },
    ball(t) {
      if (live) return sim ? { ...sim.ball(), r: lab.ball.diameter / 2 } : null;
      if (!ballT || meta.noBall || meta.wrecking) return null;
      // (between its stored frames: shared/track.js)
      const [f, a] = frameAt(t), h = times ? times[f + 1] - times[f] : 1 / meta.fps;
      if (meta.ballOut && !meta.ballOut.stopped && t > meta.ballOut.t) return null;
      return { ...trackAt(ballT, ballT.length / 6, f + a, h), r: lab.ball.diameter / 2 };
    },
    events(t0, t1) { const lo = Math.min(t0, t1), hi = Math.max(t0, t1), ev = live ? liveEvents : (meta ? meta.events : []); return ev.filter(e => e.t >= lo && e.t < hi); },
    async warm(renderer, camera) {
      tex = await bondsTextures(THREE);
      if (live && !sim) {
        const m = await import('@dimforge/rapier3d-simd-compat'), R = m.default ?? m; await R.init();
        const b = params.ballIn ?? { p: [st.window.entry, st.impact[1], st.impact[2]], v: [30, 0, 0] };
        const tF = (st.centre[0] - 0.05 - b.p[0]) / Math.max(b.v[0], 1e-3), impact = [st.centre[0] - 0.05, b.p[1] + b.v[1] * tF - 4.905 * tF * tF, b.p[2] + b.v[2] * tF];
        const wall = buildWall(st, { impact, finePieces: 5, fineRadius: 0.16 });
        sim = createWallSim(R, st, { ballIn: b, ball: lab.ball, dt: LIVE_DT, soften: LIVE_SOFTEN, wall });
        const bounds = wallBounds(wall.pieces);
        build(wall.pieces.map(p => ({ ...pieceTriangles(p, bounds), tint: tintOf(p.brick), cell: cellOf(p.brick) })), 2, true);
        inst.step(0);
      } else if (!live && !xf) {
        const url = ctx.dataUrl, get = async n => (await fetch(url + n)).arrayBuffer();
        meta = await (await fetch(url + 'meta.json')).json();
        inst.duration = meta.duration; inst.fps = meta.fps; inst.ballOut = meta.ballOut ?? null;
        if (meta.ram) {
          const [fb, db] = await Promise.all([get('force'), get('drift')]), Fr = new Float32Array(fb), Dr = new Float32Array(db), at = t => Math.min(meta.frames - 1, Math.max(0, Math.round(t * meta.fps)));
          // the ram (a racked wall): its push (N) and how far it has moved the wall's top (m), for a gauge
          inst.press = { speed: meta.wall.speed, force: t => Fr[at(t)], travel: t => Dr[at(t)], maxForce: meta.ram.peak, peak: { force: meta.ram.peak, travel: meta.ram.peakDrift }, horizontal: true };
        }
        const [pos, nrm, bb, fresh, jnt, piece, x, ball, kind] = await Promise.all(['geo_pos', 'geo_nrm', 'geo_bb', 'geo_fresh', 'geo_joint', 'geo_piece', 'xf', 'ball', ...(meta.hasKind ? ['geo_kind'] : [])].map(get));
        const Kd = kind ? new Uint8Array(kind) : null, v2 = (meta.geoVersion ?? 1) >= 2;
        // (geoVersion 2: where each vertex is on its brick's face, where it stood, its face's tangent and its brick face's size)
        const [U, RS, TG, FS] = v2 ? (await Promise.all(['geo_buv', 'geo_rest', 'geo_tan', 'geo_fsz'].map(get))).map(b => new Float32Array(b)) : [];
        if (meta.timesFile) times = new Float32Array(await get(meta.timesFile));
        if (meta.wrecking) {
          // the wrecking ball and its line
          const ballM = paintedSteel(THREE, tex.painted), lineM = wireRope(THREE, TSL, meta.wrecking.length ?? 4);
          // (its worn steel and the rope reflect the lab at the wreck: STAGE's nearest probe)
          for (const mm of [ballM, lineM]) ctx.probes?.apply(mm, { at: [st.centre[0], 1.2, st.centre[2]] });
          const ball = new THREE.Mesh(new THREE.SphereGeometry(meta.wrecking.radius, 64, 40), ballM), line = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1, 16, 1, true), lineM);
          ball.castShadow = true; line.castShadow = true; group.add(ball, line); wreck = { ball, line, v: new THREE.Vector3() };
        }
        const P = new Float32Array(pos), N = new Float32Array(nrm), B = new Float32Array(bb), F = new Uint8Array(fresh), Jn = new Uint8Array(jnt), I = new Uint16Array(piece);
        xf = new Float32Array(x); ballT = new Float32Array(ball);
        const list = []; let s = 0;
        for (let k = 0; k < meta.pieces; k++) {
          let e = s; while (e < I.length && I[e] === k) e++;
          list.push({ position: P.slice(s * 3, e * 3), normal: N.slice(s * 3, e * 3), bb: B.slice(s * 4, e * 4), fresh: Float32Array.from(F.subarray(s, e), v => v / 255), joint: Float32Array.from(Jn.subarray(s, e), v => v / 255), steel: Kd ? Float32Array.from(Kd.subarray(s, e), v => v / 255) : null, tint: tintOf(meta.pieceBrick ? meta.pieceBrick[k] : k), cell: cellOf(meta.pieceBrick ? meta.pieceBrick[k] : k),
            ...(v2 ? { buv: U.slice(s * 2, e * 2), rest: RS.slice(s * 3, e * 3), tan: TG.slice(s * 3, e * 3), fsz: FS.slice(s * 2, e * 2) } : {}) });
          s = e;
        }
        // (when each joint opened, read from the frames: the mortar crumbles there, and crumbs fall)
        const nf = times ? Math.min(times.length, meta.frames) : meta.frames, frameTime = f => times ? times[Math.min(nf - 1, f)] : f / meta.fps;
        const breaks = v2 ? { ...jointBreaks(THREE, list, xf, meta.pieces, frameTime, nf, meta.lengthAxis ?? 2, meta.pieceBrick), uT } : null;
        // (its corners knocked off where they come free: chips.js)
        const cut = breaks ? chipPieces(list, breaks, xf, meta.pieces, frameTime, nf, meta.lengthAxis ?? 2) : list;
        if (cut.chips) breaks.chipped = true;
        build(cut, meta.lengthAxis ?? 2, v2, !!meta.ram, breaks);
        if (breaks) { crumbs = crumbsMesh(THREE, TSL, breaks, xf, meta.pieces, frameTime, nf, uT, mm => studioEnv(THREE, mm)); if (crumbs) group.add(crumbs); }
        inst.pose(0);
      }
      await warmStudio(THREE, renderer, ctx.scene);
      await renderer.compileAsync(group, camera, ctx.scene);
    },
    stats() { const nc = crumbs?.userData.crumbs ?? 0; return { ms: lastMs, pieces: np, particles: nc, triangles: tris + nc * 20 }; },
    dispose() { mesh?.geometry.dispose(); material?.dispose(); tf?.dispose(); sim?.free(); crumbs?.geometry.dispose(); crumbs?.material.dispose(); },
  };
  function build(list, lengthAxis, photographed, cracks = false, breaks = null) {
    np = list.length; tf = pieceTransforms(THREE, np); material = wallMaterial(THREE, TSL, 0.01, tf, photographed ? tex : {}, lengthAxis, cracks, breaks);
    mesh = piecesMesh(THREE, material, list); tris = list.reduce((t, g) => t + g.position.length / 9, 0);
    group.add(mesh);
  }
  return inst;
}
