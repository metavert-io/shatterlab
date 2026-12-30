// A torn sheet's edges (looks only: from the bake's final triangles, nothing here changes how it tears). Every edge the tear
// opened (an edge of one final triangle that is not the sheet's own border) carries a strip in the sheet's plane, outward
// from the triangle, as wide as the edge has opened (up to the material's width): paper's loose fibres, the corrugated
// medium a torn cardboard's liners leave showing, the threads pulled out of a woven cotton. Its look is drawn per material
// in the strip's own coordinates (u: mm along the edge, v: 0 at the edge to 1 at the strip's outer side).
//   const fr = tearFringe(THREE, TSL, meta, tris, P0, material, colour)   P0: every point's first place
//   fr.update(P)  each frame, after the points move;  fr.mesh, fr.dispose()
const FRINGE = {
  // (widths chosen from photographs: paper's fibres about a millimetre, a B-flute board's medium 3 to 4 mm past the liner,
  // cotton's threads 2 to 6 mm)
  paper: { width: 0.0012 },
  cardboard: { width: 0.0035 },
  fabric: { width: 0.006 },
};

export function tearFringe(THREE, TSL, meta, tris, P0, material, colour) {
  const n = meta.points, cfg = FRINGE[material] ?? FRINGE.paper;
  // the sheet's border at rest: the two axes it spans (its normal the third, the one it barely spans at rest)
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], P0[i * 3 + c]); hi[c] = Math.max(hi[c], P0[i * 3 + c]); }
  const span = [0, 1, 2].map(c => hi[c] - lo[c]), ax = [0, 1, 2].sort((a, b) => span[b] - span[a]).slice(0, 2);
  const onBorder = i => ax.some(c => Math.abs(P0[i * 3 + c] - lo[c]) < 1e-4 || Math.abs(P0[i * 3 + c] - hi[c]) < 1e-4);
  // edges used by one final triangle, and that triangle's third point
  const E = new Map();
  for (let t = 0; t < tris.length / 3; t++) for (let e = 0; e < 3; e++) {
    const a = tris[t * 3 + e], b = tris[t * 3 + (e + 1) % 3], c = tris[t * 3 + (e + 2) % 3], key = a < b ? a * n + b : b * n + a;
    const v = E.get(key); if (v) v.count++; else E.set(key, { a, b, c, count: 1 });
  }
  const edges = []; for (const e of E.values()) if (e.count === 1 && !(onBorder(e.a) && onBorder(e.b))) edges.push(e);
  // each point's twin (the other side of its tear: the point that stood in the same place)
  const key = i => `${Math.round(P0[i * 3] * 1e5)},${Math.round(P0[i * 3 + 1] * 1e5)},${Math.round(P0[i * 3 + 2] * 1e5)}`;
  const at = new Map(); for (let i = 0; i < n; i++) { const k = key(i), v = at.get(k); if (v) v.push(i); else at.set(k, [i]); }
  const twin = i => at.get(key(i)).filter(j => j !== i);
  const ends = [...new Set(edges.flatMap(e => [e.a, e.b]))], slot = new Map(ends.map((p, k) => [p, k])), twins = ends.map(twin);
  const E2 = edges.length, V = E2 * 4;
  const pos = new Float32Array(V * 3), uvA = new Float32Array(V * 2), seedA = new Float32Array(V);
  let s = 5; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  edges.forEach((e, k) => {
    const len = Math.hypot(P0[e.b * 3] - P0[e.a * 3], P0[e.b * 3 + 1] - P0[e.a * 3 + 1], P0[e.b * 3 + 2] - P0[e.a * 3 + 2]) * 1000, r = rnd() * 100;
    uvA.set([0, 0, len, 0, 0, 1, len, 1], k * 8); seedA.fill(r, k * 4, k * 4 + 4);
  });
  const index = new Uint32Array(E2 * 6); for (let k = 0; k < E2; k++) index.set([k * 4, k * 4 + 1, k * 4 + 2, k * 4 + 1, k * 4 + 3, k * 4 + 2], k * 6);
  const g = new THREE.BufferGeometry(), pa = new THREE.BufferAttribute(pos, 3); pa.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position', pa); g.setAttribute('fuv', new THREE.BufferAttribute(uvA, 2)); g.setAttribute('fseed', new THREE.BufferAttribute(seedA, 1));
  g.setIndex(new THREE.BufferAttribute(index, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 10);
  const na = new THREE.BufferAttribute(new Float32Array(V * 3), 3); na.setUsage(THREE.DynamicDrawUsage); g.setAttribute('normal', na);
  const tn = new Float32Array(E2 * 3);
  const mat = fringeMaterial(THREE, TSL, material, colour);
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = false;
  const out = new Float32Array(ends.length * 3), wid = new Float32Array(ends.length);
  return {
    mesh, edges: E2,
    update(P) {
      out.fill(0);
      // (each end's outward direction: the sum over its torn edges of the in-plane perpendicular away from the triangle)
      edges.forEach((e, q) => {
        const A = e.a * 3, B = e.b * 3, C = e.c * 3, ex = P[B] - P[A], ey = P[B + 1] - P[A + 1], ez = P[B + 2] - P[A + 2], fx = P[C] - P[A], fy = P[C + 1] - P[A + 1], fz = P[C + 2] - P[A + 2];
        const nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx;
        let ox = ey * nz - ez * ny, oy = ez * nx - ex * nz, oz = ex * ny - ey * nx;
        const mx = (P[A] + P[B]) / 2 - P[C], my = (P[A + 1] + P[B + 1]) / 2 - P[C + 1], mz = (P[A + 2] + P[B + 2]) / 2 - P[C + 2];
        if (ox * mx + oy * my + oz * mz < 0) { ox = -ox; oy = -oy; oz = -oz; }
        const l = Math.hypot(ox, oy, oz) || 1, ln = Math.hypot(nx, ny, nz) || 1;
        tn[q * 3] = nx / ln; tn[q * 3 + 1] = ny / ln; tn[q * 3 + 2] = nz / ln;
        for (const p of [e.a, e.b]) { const k = slot.get(p) * 3; out[k] += ox / l; out[k + 1] += oy / l; out[k + 2] += oz / l; }
      });
      // (as wide as the tear has opened there: the distance to the point's twin, up to the material's width)
      ends.forEach((p, k) => {
        const o = k * 3, l = Math.hypot(out[o], out[o + 1], out[o + 2]) || 1; out[o] /= l; out[o + 1] /= l; out[o + 2] /= l;
        let gap = 0; for (const j of twins[k]) gap = Math.max(gap, Math.hypot(P[p * 3] - P[j * 3], P[p * 3 + 1] - P[j * 3 + 1], P[p * 3 + 2] - P[j * 3 + 2]));
        if (!twins[k].length) gap = cfg.width * 2;
        wid[k] = Math.min(cfg.width, gap * 0.5);
      });
      edges.forEach((e, k) => {
        const o = k * 12, ka = slot.get(e.a), kb = slot.get(e.b), A = e.a * 3, B = e.b * 3;
        for (let c = 0; c < 3; c++) {
          pos[o + c] = P[A + c]; pos[o + 3 + c] = P[B + c];
          pos[o + 6 + c] = P[A + c] + out[ka * 3 + c] * wid[ka]; pos[o + 9 + c] = P[B + c] + out[kb * 3 + c] * wid[kb];
          for (let j = 0; j < 4; j++) na.array[o + j * 3 + c] = tn[k * 3 + c];
        }
      });
      pa.needsUpdate = true; na.needsUpdate = true;
    },
    dispose() { g.dispose(); mat.dispose(); },
  };
}

function fringeMaterial(THREE, TSL, material, colour) {
  const { attribute, float, vec3, fract, floor, sin, smoothstep, step, mix, pow, abs, max } = TSL, one = float(1);
  const uv = attribute('fuv', 'vec2'), seed = attribute('fseed', 'float'), u = uv.x, v = uv.y;
  const hash = x => fract(sin(x.mul(12.9898).add(seed.mul(78.233))).mul(43758.5453));
  const base = new THREE.Color(colour), c = vec3(base.r, base.g, base.b);
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
  let mask, col;
  if (material === 'fabric') {
    // threads every 0.5 mm along the edge (the weave's), each pulled out a random length, a little wavy; the yarn's colour,
    // a touch lighter where it frays
    const k = floor(u.mul(2)), w = fract(u.mul(2).add(sin(v.mul(9).add(k)).mul(0.08))), L = pow(hash(k), float(1.6));
    mask = step(w, float(0.42)).mul(step(v, L));
    col = c.mul(mix(float(1.1), float(1.3), v));
  } else if (material === 'cardboard') {
    // the medium: its flutes 6.1 mm apart (B flute) across the strip, lit and shadowed in turn; its outer side torn ragged;
    // the liner's cut edge a dark line along the sheet
    const rag = TSL.mx_noise_float(vec3(u.mul(0.9), seed, 0)).mul(0.25).add(TSL.mx_noise_float(vec3(u.mul(4), seed, 2)).mul(0.12)).add(0.72);
    mask = step(v, rag);
    const flute = sin(u.mul(2 * Math.PI / 6.1)).mul(0.5).add(0.5);
    col = c.mul(vec3(1.2, 1.14, 1.0)).mul(mix(float(1.05), float(0.8), flute)).mul(mix(float(0.6), one, smoothstep(float(0.0), float(0.1), v)));
  } else {
    // paper: fibres, a few hundredths of a millimetre thick and up to a millimetre long, as a fine fuzz along the edge,
    // whiter than the sheet (its fibres catch the light loose)
    const k = floor(u.mul(12)), L = pow(hash(k), float(2.2)).mul(0.85).add(0.15);
    mask = step(v, L).mul(step(fract(u.mul(12)), float(0.55)));
    col = mix(c, vec3(1, 1, 1), 0.35);
  }
  // (lit as the sheet is, and a little by the light through it: loose fibres and a thin medium pass light, so the strip is
  // never darker than the face beside it; it takes no shadow, which in the sheet's own plane would be acne)
  m.colorNode = col; m.emissiveNode = col.mul(material === 'fabric' ? 0.12 : 0.3); m.opacityNode = mask; m.alphaTest = 0.5;
  return m;
}
