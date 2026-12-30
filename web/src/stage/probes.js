// Reflection probes: the lab's own light for what reflects it. Each probe is a cube capture of the set (the room, the
// fixtures' lit faces, the stations at rest, the softboxes) taken once after the page loads, prefiltered for roughness
// (three's PMREM), placed along the line and in the set-piece bays. A material given the probes reflects the lab it
// stands in, and takes its diffuse light from it too (the bounce: the lit floor and set lighting what is near them),
// in place of the studio photograph that lights the scene (scene.environment), which stays for everything else.
//
//   const probes = createProbes(THREE, renderer, scene, { at: [[x, y, z], ...], bays: [[x, y, z], ...], size: 256 })
//                                                 at: the line's probes (the field along x); bays: probes off the line,
//                                                 in a set piece's bay, reached only by apply(m, { at }) and nearest()
//   await probes.capture({ hide: [objects] })     once, after the set and the stations are built and before the warm
//   probes.apply(material, { at })                the material reflects the probes: blended along the line by its
//                                                 fragments' x (at: omitted), or the one nearest a point ([x, y, z])
//   probes.envNode(), probes.nearest([x, y, z])   the same as a node (for material.envNode) / a probe's texture
//   probes.intensity                              a uniform: the probes' light scale (1 = as captured)
// The GLASS, BONDS and SOLIDS modules call probes.apply(material) in their create() for anything polished (steel, chrome,
// glass, water); ctx.probes is the page's (stage/stations.js passes it), null before capture or with ?noprobes.
import { pipelinesOf } from './pipelines.js';
import { Fn, vec3, float, positionWorld, pmremTexture, uniform, smoothstep, If } from 'three/tsl';

export function createProbes(THREE, renderer, scene, { at, bays = [], size = 256, near = 0.05, far = 80 } = {}) {
  const list = [...at, ...bays].map(p => ({ p: new THREE.Vector3(...p), pmrem: null }));
  const intensity = uniform(1);
  let nodeField = null;
  // (the field along the line is the line's probes only: a bay's probe beside the line, as the bottle's, would put its
  // bay's view on the line's floor and racks at its x)
  const field = list.slice(0, at.length), xs = field.map(q => q.p.x);
  async function capture({ hide = [] } = {}) {
    // (and everything see-through: glass, liquid, cracks, smoke and dust change through the run and are not the lab's light;
    // and what refracts or shows through the frame drawn so far, transmission, a liquid's surface, reads a copy of the frame
    // that a cube face's format cannot give it, and breaks that copy for the page's later frames)
    hide = [...hide];
    scene.traverse(o => { if (o.isMesh && o.visible && !o.userData.inProbes && [o.material].flat().some(m => m && (m.transparent || m.transmission > 0 || m.transmissionNode))) hide.push(o); });
    const gen = new THREE.PMREMGenerator(renderer), was = hide.map(o => o.visible);
    hide.forEach(o => { o.visible = false; });
    const shoot = q => {
      const rt = new THREE.CubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false });
      const cam = new THREE.CubeCamera(near, far, rt); cam.position.copy(q.p); scene.add(cam);
      cam.update(renderer, scene); scene.remove(cam);
      return rt;
    };
    await pipelinesOf(renderer, () => { for (const q of list) shoot(q).dispose(); });
    for (const q of list) {
      const rt = shoot(q);
      q.pmrem = gen.fromCubemap(rt.texture);
      // (the cube itself goes once prefiltered, as the generator's own targets go: only the PMREM is sampled; 3 MB a probe)
      rt.dispose();
    }
    hide.forEach((o, i) => { o.visible = was[i]; });
    gen.dispose();
    for (const [m, o] of queued) apply(m, o);
    queued.length = 0;
  }
  const queued = [];
  // blended along x: a hat weight per probe (1 at its x, 0 at its neighbours'), only the probes whose weight is above 0
  // sampled (two at any fragment)
  function envNode() {
    if (nodeField) return nodeField;
    const sorted = field.map((q, i) => ({ q, i, x: xs[i] })).sort((a, b) => a.x - b.x);
    const nodes = sorted.map(s => pmremTexture(s.q.pmrem.texture));
    nodeField = Fn(() => {
      const x = positionWorld.x, acc = vec3(0).toVar();
      for (let k = 0; k < sorted.length; k++) {
        const xL = k > 0 ? sorted[k - 1].x : -1e6, xC = sorted[k].x, xR = k < sorted.length - 1 ? sorted[k + 1].x : 1e6;
        const w = k === 0 ? float(1).sub(smoothstep(xC, xR, x)) : k === sorted.length - 1 ? smoothstep(xL, xC, x) : smoothstep(xL, xC, x).mul(float(1).sub(smoothstep(xC, xR, x)));
        If(w.greaterThan(0.001), () => { acc.addAssign(nodes[k].rgb.mul(w)); });
      }
      return acc.mul(intensity);
    })();
    return nodeField;
  }
  const nearestOf = p => list.reduce((a, q) => (q.p.distanceToSquared(new THREE.Vector3(...p)) < a.p.distanceToSquared(new THREE.Vector3(...p)) ? q : a), list[0]);
  function nearest(p) { return nearestOf(p).pmrem.texture; }
  function apply(material, { at: p = null } = {}) {
    if (!list[0].pmrem) { queued.push([material, { at: p }]); return material; }
    material.envNode = p ? pmremTexture(nearest(p)).mul(intensity) : envNode();
    material.needsUpdate = true;
    return material;
  }
  return { capture, apply, envNode, nearest, intensity, at: list.map(q => q.p.toArray()) };
}
