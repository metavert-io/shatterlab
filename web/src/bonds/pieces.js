// BONDS' pieces in one draw: every piece's triangles in one geometry, each vertex knowing its piece (attribute `pid`), and the
// pieces' places in a float texture the vertex shader reads (two texels a piece: its centre and a scale, its rotation), as
// GLASS's pieceGeometry and pieceTransforms do. One mesh a station casts and takes its shadows like any other (its
// material's positionNode places the vertices in the shadow pass too).
//   const tf = pieceTransforms(THREE, n); tf.set(k, [x, y, z], [qx, qy, qz, qw]); tf.hide(k); tf.update()
//   const geo = mergePieces(THREE, list)   list: per piece { position, normal (Float32Array, about its centre), and any
//                                            per-vertex attributes: name -> [Float32Array, itemSize] in attrs, per piece
//                                            constants: name -> value in consts }
//   placeNodes(TSL, tf, local, normal) -> { position, normalView }: set them as a node material's positionNode and
//                                    normalNode (local, normal: the vertex's in its piece, positionLocal and normalLocal
//                                    unless given)
const TW = 1024;   // texels a row (two a piece)

export function pieceTransforms(THREE, count) {
  const rows = Math.max(1, Math.ceil(count * 2 / TW)), data = new Float32Array(TW * rows * 4);
  for (let i = 0; i < count; i++) { data[i * 8 + 3] = 1; data[i * 8 + 7] = 1; }
  const texture = new THREE.DataTexture(data, TW, rows, THREE.RGBAFormat, THREE.FloatType);
  texture.magFilter = THREE.NearestFilter; texture.minFilter = THREE.NearestFilter; texture.generateMipmaps = false; texture.needsUpdate = true;
  return {
    texture, count, data,
    set(i, p, q, s = 1) { const o = i * 8; data[o] = p[0]; data[o + 1] = p[1]; data[o + 2] = p[2]; data[o + 3] = s; data[o + 4] = q[0]; data[o + 5] = q[1]; data[o + 6] = q[2]; data[o + 7] = q[3]; },
    hide(i) { data[i * 8 + 3] = 0; },
    update() { texture.needsUpdate = true; },
    dispose() { texture.dispose(); },
  };
}

export function placeNodes(TSL, transforms, local = null, normal = null) {
  const { attribute, int, ivec2, textureLoad, positionLocal, normalLocal, cross, normalize, cameraViewMatrix, vec4, varying } = TSL;
  const qrotate = (q, v) => { const t = cross(q.xyz, v).mul(2); return v.add(t.mul(q.w)).add(cross(q.xyz, t)); };
  const id = int(attribute('pid', 'float')).mul(2);
  const at = k => ivec2(id.add(k).mod(TW), id.add(k).div(TW));
  const T0 = textureLoad(transforms.texture, at(0)), T1 = textureLoad(transforms.texture, at(1));
  const position = qrotate(T1, (local ?? positionLocal).mul(T0.w)).add(T0.xyz);
  const nW = varying(normalize(qrotate(T1, normal ?? normalLocal)), 'vBondsNormal');
  // (rotate: a piece-local direction into the world, for a normal map's frame; toView: a world direction into view)
  const qV = varying(T1, 'vBondsQ');
  return { position, normalView: normalize(cameraViewMatrix.mul(vec4(nW, 0)).xyz), rotate: v => qrotate(qV, v), toView: v => normalize(cameraViewMatrix.mul(vec4(v, 0)).xyz) };
}

export function mergePieces(THREE, list) {
  let V = 0; for (const g of list) V += g.position.length / 3;
  const P = new Float32Array(V * 3), N = new Float32Array(V * 3), pid = new Float32Array(V), extra = new Map();
  const add = (name, size) => { let a = extra.get(name); if (!a) extra.set(name, a = { size, data: new Float32Array(V * size) }); return a; };
  let o = 0;
  list.forEach((g, k) => {
    const n = g.position.length / 3;
    P.set(g.position, o * 3); N.set(g.normal, o * 3); pid.fill(k, o, o + n);
    for (const [name, [arr, size]] of Object.entries(g.attrs ?? {})) add(name, size).data.set(arr.subarray ? arr.subarray(0, n * size) : arr, o * size);
    for (const [name, value] of Object.entries(g.consts ?? {})) add(name, 1).data.fill(value, o, o + n);
    o += n;
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(N, 3)); geo.setAttribute('pid', new THREE.BufferAttribute(pid, 1));
  // (the per-vertex extras in one interleaved buffer: a pipeline takes at most 8 vertex buffers, and a photographed wall has
  // ten attributes)
  let stride = 0; for (const a of extra.values()) stride += a.size;
  if (stride) {
    const D = new Float32Array(V * stride), ib = new THREE.InterleavedBuffer(D, stride);
    let off = 0;
    for (const [name, a] of extra) {
      for (let v = 0; v < V; v++) for (let c = 0; c < a.size; c++) D[v * stride + off + c] = a.data[v * a.size + c];
      geo.setAttribute(name, new THREE.InterleavedBufferAttribute(ib, a.size, off)); off += a.size;
    }
  }
  // (the pieces move anywhere: never cull it by its rest bounds)
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
  return geo;
}
