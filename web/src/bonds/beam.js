// The reinforced concrete beam struck by a drop weight (a single shot, or the finale's), baked (tools/bonds/bake-beam.mjs):
// every concrete piece and bar segment in one mesh, each placed by its centre and rotation from a transforms texture (one
// draw, pieces.js); the weight and the two
// steel supports drawn here too (the weight is not the cannon's ball, so ball() is null). Baked only.
import { BEAM_SOLVER } from './beam-sim.js';
import { AMBIENT, studioEnv, warmStudio } from './look.js';
import { pieceTransforms, placeNodes } from './pieces.js';
import { bondsTextures, planarSet } from './textures.js';
import { props as PROPS } from '../props/index.js';
export { BEAM_SOLVER };

// the bars' bends: for each joint between two segments of a bar (meta.bars: each bar's segments in order, along x), the
// time its turn first passes 4 degrees (the scale cracks past about 1 % strain: a 12 mm bar's surface over a bend spread
// along ~40 mm; chosen); per bar vertex, that time for its nearer joint and how far it is from it (m), 1e9 and 1 elsewhere
function barBends(meta, xf, rest, I, K) {
  const np = meta.pieces, nv = I.length, bt = new Float32Array(nv).fill(1e9), bd = new Float32Array(nv).fill(1), LIM = 4 * Math.PI / 180;
  const joints = [];
  for (const bar of meta.bars ?? []) for (let s = 0; s + 1 < bar.length; s++) {
    const a = bar[s], b = bar[s + 1];
    let t = 1e9;
    for (let f = 1; f < meta.frames; f++) {
      const i = (f * np + a) * 7, j = (f * np + b) * 7, d = Math.abs(xf[i + 3] * xf[j + 3] + xf[i + 4] * xf[j + 4] + xf[i + 5] * xf[j + 5] + xf[i + 6] * xf[j + 6]);
      if (2 * Math.acos(Math.min(1, d)) > LIM) { t = f / meta.fps; break; }
    }
    // (where the joint stood: between the two segments' first places)
    joints.push({ a, b, t, x: (xf[a * 7] + xf[b * 7]) / 2 });
  }
  for (let v = 0; v < nv; v++) {
    if (!K[v]) continue;
    for (const J of joints) if (I[v] === J.a || I[v] === J.b) { const d = Math.abs(rest[v * 3] - J.x); if (d < bd[v]) { bd[v] = d; bt[v] = J.t; } }
  }
  return [bt, bd];
}

export function createBeamStation(ctx) {
  const { THREE, TSL } = ctx, group = new THREE.Group();
  let meta = null, xf = null, wt = null, mesh = null, tf = null, np = 0, tris = 0, lastMs = 0, weight = null;
  const { attribute, vec3, float, mix, fract, sin, normalize, positionLocal, smoothstep, step } = TSL;
  // one material for concrete and bars, by each vertex's kind (attribute steel: 1 on a bar). Photographed when the sets were
  // fetched (textures.js): cast faces the formed concrete set, faces broken through it the gravel-embedded set (its
  // aggregate showing), both across each face in 3D from where it stood (attribute rest); the bars B500B's dark mill scale
  // with a little rust (the rebar set), ribbed: a 12 mm bar's transverse ribs every 7.5 mm, drawn in its normal
  let pieces = null, tex = {};
  const uT = TSL.uniform(0);   // (the page's time: the bars' scale flaking where they have bent)
  const piecesMaterial = transforms => {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 }); m.envMap = studioEnv(THREE, m); m.envMapIntensity = 0.45;
    const fresh = attribute('fresh', 'float'), isSteel = attribute('steel', 'float'), place = placeNodes(TSL, transforms);
    m.positionNode = place.position; m.userData.isSteel = isSteel;
    if (tex.concrete && tex.broken && tex.rebar) {
      const rest = attribute('rest', 'vec3'), nL = TSL.normalLocal, one = float(1);
      const C = planarSet(TSL, tex.concrete, rest, nL, 1.2), Bk = planarSet(TSL, tex.broken, rest, nL, 4.0, 1.4), Rb = planarSet(TSL, tex.rebar, rest, nL, 6.0, 0.6);
      const rib = sin(rest.x.mul(2 * Math.PI / 0.0075)), ribN = normalize(Rb.n.add(vec3(TSL.cos(rest.x.mul(2 * Math.PI / 0.0075)).mul(0.55), 0, 0)));
      // (the bars: hot-rolled B500B's mill scale, a blue-black oxide a little glossy, mottled by the rebar set's light and
      // dark; rust in a few patches where the scale has broken (the set's own rust, a sixth of the bar); and within 30 mm of
      // a joint the bar has bent through more than 4 degrees, the scale cracked off it in flakes, the steel bright under it
      // (attributes bt: when that joint passed 4 degrees, bd: how far this point is from it). Colours chosen)
      const rl = TSL.dot(Rb.a, vec3(0.3, 0.59, 0.11)), rq = TSL.mx_noise_float(rest.mul(vec3(40, 160, 160))).mul(0.7).add(TSL.mx_noise_float(rest.mul(300)).mul(0.3));
      const rust = smoothstep(float(0.38), float(0.5), rq), scaleC = vec3(0.045, 0.05, 0.058).mul(rl.mul(1.6).add(0.55));
      const bent = step(attribute('bt', 'float'), uT).mul(one.sub(smoothstep(float(0.012), float(0.03), attribute('bd', 'float'))));
      const flake = bent.mul(smoothstep(float(-0.1), float(0.05), TSL.mx_noise_float(rest.mul(vec3(260, 520, 520)))));
      const bar = mix(mix(scaleC, Rb.a.mul(vec3(0.75, 0.6, 0.5)), rust), vec3(0.42, 0.43, 0.44), flake).mul(rib.mul(0.08).add(1));
      // (the concrete grey, as cement is: the photographs' colour kept to a quarter, their light and dark whole)
      const grey = c => { const l = TSL.dot(c, vec3(0.3, 0.59, 0.11)); return mix(vec3(l, l, l), c, 0.25).mul(vec3(0.96, 0.98, 1.02)); };
      // (a face broken through the concrete: the coarse aggregate showing, 8 to 16 mm river gravel in a grey paste, the
      // stones' tones from beige to near-black, some pulled out leaving their dark sockets; drawn over the gravel set's
      // photograph. C30/37's coarse aggregate about 40 % of a face; sizes and tones chosen)
      const wv = TSL.mx_worley_noise_vec2(rest.mul(85)), stone = one.sub(smoothstep(float(0.36), float(0.44), wv.x.add(TSL.mx_noise_float(rest.mul(400)).mul(0.04))));
      const tone = TSL.mx_noise_float(rest.mul(42)).mul(0.5).add(0.5), sock = smoothstep(float(0.7), float(0.76), TSL.mx_noise_float(rest.mul(37).add(5.3)).mul(0.5).add(0.5));
      const stoneC = mix(mix(vec3(0.2, 0.19, 0.17), vec3(0.42, 0.37, 0.3), smoothstep(float(0.2), float(0.6), tone)), vec3(0.3, 0.3, 0.31), smoothstep(float(0.6), float(0.9), tone));
      const paste = grey(Bk.a).mul(1.08), agg = mix(paste, mix(stoneC, vec3(0.05, 0.05, 0.05), sock), stone);
      const conc = mix(grey(C.a).mul(1.1), agg, fresh);
      m.colorNode = mix(conc, bar, isSteel); m.emissiveNode = conc.mul(AMBIENT).mul(one.sub(isSteel));
      m.roughnessNode = mix(mix(C.orm.y.mul(0.6).add(0.38), mix(Bk.orm.y, float(0.55), stone.mul(one.sub(sock))), fresh), mix(mix(float(0.42), float(0.85), rust), float(0.32), flake), isSteel);
      m.metalnessNode = isSteel.mul(mix(mix(float(0.55), float(0.05), rust), float(1), flake)); m.aoNode = mix(mix(C.orm.x, mix(Bk.orm.x, float(0.35), stone.mul(sock)), fresh), Rb.orm.x, isSteel);
      m.normalNode = place.toView(normalize(place.rotate(mix(mix(C.n, Bk.n, fresh), ribN, isSteel))));
      return m;
    }
    const grain = fract(sin(positionLocal.x.mul(1913.1).add(positionLocal.y.mul(1577.3)).add(positionLocal.z.mul(931.7))).mul(43758.5));
    // cast faces a smooth grey; faces broken through the concrete rougher and lighter, with its aggregate showing; the
    // bars rusty-dark ribbed steel
    const cc = mix(vec3(0.5, 0.5, 0.48).add(grain.mul(0.04)), vec3(0.66, 0.64, 0.6).add(grain.mul(0.16)), fresh);
    m.colorNode = mix(cc, vec3(0.42, 0.35, 0.3), isSteel); m.emissiveNode = cc.mul(AMBIENT).mul(float(1).sub(isSteel));
    m.metalnessNode = isSteel.mul(0.7); m.roughnessNode = mix(float(0.92), float(0.6), isSteel);
    m.normalNode = place.normalView;
    return m;
  };
  // the weight: painted steel
  const rig = new THREE.MeshStandardNodeMaterial({ color: 0x3c4148, metalness: 0.6, roughness: 0.45 }); rig.envMap = studioEnv(THREE, rig);
  const inst = {
    group, duration: 0.3, fps: 1000, ballOut: null,
    pose(t) {
      if (!xf) return;
      const t0 = performance.now(), u = Math.min(meta.frames - 1, Math.max(0, t * meta.fps)), f = Math.min(meta.frames - 2, Math.floor(u)), a = u - f;
      const D = tf.data; uT.value = t;
      for (let k = 0; k < np; k++) {
        const i = (f * np + k) * 7, j = ((f + 1) * np + k) * 7, o = k * 8;
        D[o] = xf[i] + (xf[j] - xf[i]) * a; D[o + 1] = xf[i + 1] + (xf[j + 1] - xf[i + 1]) * a; D[o + 2] = xf[i + 2] + (xf[j + 2] - xf[i + 2]) * a;
        let rx = xf[j + 3], ry = xf[j + 4], rz = xf[j + 5], rw = xf[j + 6];
        if (xf[i + 3] * rx + xf[i + 4] * ry + xf[i + 5] * rz + xf[i + 6] * rw < 0) { rx = -rx; ry = -ry; rz = -rz; rw = -rw; }
        const qx = xf[i + 3] + (rx - xf[i + 3]) * a, qy = xf[i + 4] + (ry - xf[i + 4]) * a, qz = xf[i + 5] + (rz - xf[i + 5]) * a, qw = xf[i + 6] + (rw - xf[i + 6]) * a, l = Math.hypot(qx, qy, qz, qw) || 1;
        D[o + 4] = qx / l; D[o + 5] = qy / l; D[o + 6] = qz / l; D[o + 7] = qw / l;
      }
      tf.update();
      const p = [0, 1, 2].map(c => wt[f * 6 + c] + (wt[(f + 1) * 6 + c] - wt[f * 6 + c]) * a);
      weight.position.set(p[0], p[1], p[2]);
      lastMs = performance.now() - t0;
    },
    ball() { return null; },
    // the weight, for a camera to follow
    weight(t) { if (!wt) return null; const f = Math.min(meta.frames - 1, Math.max(0, Math.round(t * meta.fps))); return { p: [wt[f * 6], wt[f * 6 + 1], wt[f * 6 + 2]], v: [wt[f * 6 + 3], wt[f * 6 + 4], wt[f * 6 + 5]], r: meta.weight.radius }; },
    events(t0, t1) { const lo = Math.min(t0, t1), hi = Math.max(t0, t1); return (meta?.events ?? []).filter(e => e.t >= lo && e.t < hi); },
    async warm(renderer, camera) {
      if (!xf) {
        const url = ctx.dataUrl, get = async n => (await fetch(url + n)).arrayBuffer();
        meta = await (await fetch(url + 'meta.json')).json();
        inst.duration = meta.duration; inst.fps = meta.fps;
        const [pos, nrm, fresh, kind, piece, x, w] = await Promise.all(['geo_pos', 'geo_nrm', 'geo_fresh', 'geo_kind', 'geo_piece', 'xf', 'weight'].map(get));
        const P = new Float32Array(pos), N = new Float32Array(nrm), Fr = new Uint8Array(fresh), K = new Uint8Array(kind), I = new Uint16Array(piece);
        xf = new Float32Array(x); wt = new Float32Array(w);
        // one geometry: the baked vertices as they are (each knows its piece), a transforms texture for the pieces
        tex = await bondsTextures(THREE);
        np = meta.pieces; tf = pieceTransforms(THREE, np); pieces = piecesMaterial(tf);
        // (the bars' steel reflects the lab at the beam, STAGE's nearest probe, once it is taken; the concrete is matte and
        // keeps the studio's light)
        if (ctx.probes) {
          const studio = TSL.pmremTexture(pieces.envMap), steel = pieces.userData.isSteel;
          ctx.probes.apply({ set envNode(v) { pieces.envNode = TSL.mix(studio, v, steel); }, set needsUpdate(x) { pieces.needsUpdate = x; } }, { at: [ctx.station.centre[0], 1, ctx.station.centre[2]] });
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
        g.setAttribute('pid', new THREE.BufferAttribute(Float32Array.from(I), 1));
        g.setAttribute('fresh', new THREE.BufferAttribute(Float32Array.from(Fr, v => v / 255), 1)); g.setAttribute('steel', new THREE.BufferAttribute(Float32Array.from(K), 1));
        // (where each vertex stood: its piece's first place, for the photographs across the faces)
        const rest = new Float32Array(P.length); for (let v = 0; v < I.length; v++) for (let c = 0; c < 3; c++) rest[v * 3 + c] = P[v * 3 + c] + xf[I[v] * 7 + c];
        g.setAttribute('rest', new THREE.BufferAttribute(rest, 3));
        { const [bt, bd] = barBends(meta, xf, rest, I, K); g.setAttribute('bt', new THREE.BufferAttribute(bt, 1)); g.setAttribute('bd', new THREE.BufferAttribute(bd, 1)); }
        g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
        mesh = new THREE.Mesh(g, pieces); mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false; group.add(mesh); tris = I.length / 3;
        weight = new THREE.Mesh(new THREE.SphereGeometry(meta.weight.radius, 48, 32), rig); weight.castShadow = true; group.add(weight);
        // (the weight's painted steel reflects the lab at the beam: the nearest probe)
        ctx.probes?.apply(rig, { at: [ctx.station.centre[0], 1, ctx.station.centre[2]] });
        // the supports: the props' (web/src/props/beamsupports.js), their blocks where the bake has them, on pedestals down
        // to the drop tower's base plate (set.js: 30 mm thick on the floor)
        group.add(PROPS.beamSupports.create(THREE, { supports: meta.supports, base: 0.03, probes: ctx.probes, at: [ctx.station.centre[0], 1, ctx.station.centre[2]] }).group);
        inst.pose(0);
      }
      await warmStudio(THREE, renderer, ctx.scene);
      await renderer.compileAsync(group, camera, ctx.scene);
    },
    stats() { return { ms: lastMs, pieces: np, particles: 0, triangles: tris }; },
    dispose() { mesh?.geometry.dispose(); pieces?.dispose(); tf?.dispose(); rig.dispose(); weight?.geometry.dispose(); },
  };
  return inst;
}
