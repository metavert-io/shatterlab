// The shoot's light fixtures, as bodies in shot: a fresnel (a round lens with concentric rings, cooling fins, four barn
// doors, a yoke) and an LED panel (a thin housing, a diffuser over a grid of emitters, a yoke and barn doors), on a stand
// or hung from a drop pipe. Their faces are emissive, so they show in reflections (the reflection probes capture them)
// and bloom. Stand-ins until PROPS' bodies land in web/src/props/: same placement API, so set.js swaps the bodies only.
//
//   const fx = createFixtures(THREE, { mat, steelDark, chrome })
//   fx.fresnel(light, { size, faceGlow, doors, stand | hang })   -> Group, its face looking along the light
//   fx.panel(light | { position, target }, { w, h, faceGlow, stand | hang, doors })
// (light: a SpotLight/RectAreaLight or { position, target: { position } }; stand: true puts it on a stand to the floor,
// hang: a height to drop a pipe up to)
import { vec3, float, uv, abs, fract, smoothstep, length, max } from 'three/tsl';

export function createFixtures(THREE, { mat, body, black }) {
  const glowMat = new Map();
  // a fresnel's lens: concentric steps catching the lamp, brightest at the middle (radial uv from a CircleGeometry)
  const lensMat = (glow, tint) => {
    const k = `lens|${glow}|${tint}`; if (glowMat.has(k)) return glowMat.get(k);
    const m = mat(new THREE.MeshBasicNodeMaterial({ fog: false }));
    const r = length(uv().sub(0.5)).mul(2), ring = smoothstep(0.0, 0.18, abs(fract(r.mul(7)).sub(0.5)));
    m.colorNode = vec3(...tint).mul(float(glow)).mul(smoothstep(1.0, 0.0, r).mul(0.6).add(0.4)).mul(ring.mul(0.35).add(0.65));
    glowMat.set(k, m); return m;
  };
  // an LED panel's diffuser: even, its emitters faintly showing as a grid, its edge a little darker
  const diffMat = (glow, tint, cols, rows) => {
    const k = `diff|${glow}|${tint}|${cols}|${rows}`; if (glowMat.has(k)) return glowMat.get(k);
    const m = mat(new THREE.MeshBasicNodeMaterial({ fog: false }));
    const g = max(abs(fract(uv().x.mul(cols)).sub(0.5)), abs(fract(uv().y.mul(rows)).sub(0.5)));
    const edge = smoothstep(0.0, 0.04, uv().x).mul(smoothstep(1.0, 0.96, uv().x)).mul(smoothstep(0.0, 0.04, uv().y)).mul(smoothstep(1.0, 0.96, uv().y));
    m.colorNode = vec3(...tint).mul(float(glow)).mul(smoothstep(0.5, 0.3, g).mul(0.12).add(0.88)).mul(edge.mul(0.25).add(0.75));
    glowMat.set(k, m); return m;
  };
  const add = (parent, geo, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; parent.add(o); return o; };
  const posOf = l => l.position, aimOf = l => l.target?.position ?? l.target;

  // a stand from the floor to a fixture (a roller-base combo stand: three legs, a riser, a spigot), or a drop pipe from it
  // up to a height (hung from the rigging)
  const support = (g, at, { stand, hang }) => {
    if (hang) {
      const len = Math.max(0.2, hang - at.y);
      const pipe = add(g, new THREE.CylinderGeometry(0.024, 0.024, len, 10), body, at.x, at.y + len / 2 + 0.1, at.z);
      add(g, new THREE.BoxGeometry(0.09, 0.07, 0.09), black, at.x, at.y + 0.12, at.z);   // the clamp
      return pipe;
    }
    if (stand) {
      const h = at.y - 0.12;
      add(g, new THREE.CylinderGeometry(0.019, 0.024, h, 10), body, at.x, h / 2 + 0.16, at.z);
      add(g, new THREE.CylinderGeometry(0.032, 0.032, 0.36, 10), body, at.x, 0.36, at.z);   // the base's riser
      for (let k = 0; k < 3; k++) {
        const a = k * 2.094 + 0.3, leg = add(g, new THREE.BoxGeometry(0.6, 0.03, 0.03), black, at.x + Math.cos(a) * 0.3, 0.12, at.z + Math.sin(a) * 0.3);
        leg.rotation.y = -a;
        add(g, new THREE.CylinderGeometry(0.035, 0.035, 0.03, 12).rotateX(Math.PI / 2), black, at.x + Math.cos(a) * 0.6, 0.035, at.z + Math.sin(a) * 0.6).rotation.y = -a;   // a castor
      }
    }
    return null;
  };

  // a fresnel: the body a drum along -z of its head group (the face at z = 0, looking down +z), barn doors round the face
  function fresnel(light, { size = 0.4, faceGlow = 24, tint = [1.0, 0.86, 0.68], doors = 0.7, stand = false, hang = 0 } = {}) {
    const g = new THREE.Group(); g.name = 'fixture:fresnel';
    const p = posOf(light), t = aimOf(light), head = new THREE.Group();
    head.position.copy(p); head.lookAt(t); g.add(head);
    const r = size / 2, L = size * 0.9;
    add(head, new THREE.CylinderGeometry(r, r * 0.94, L, 28).rotateX(Math.PI / 2), body, 0, 0, -L / 2);
    for (let k = 1; k < 5; k++) add(head, new THREE.CylinderGeometry(r * 1.04, r * 1.04, 0.012, 28).rotateX(Math.PI / 2), black, 0, 0, -L * (0.15 + k * 0.16));   // the cooling fins
    add(head, new THREE.CylinderGeometry(r * 1.06, r * 1.06, 0.03, 28).rotateX(Math.PI / 2), black, 0, 0, -0.012);         // the bezel
    const face = new THREE.Mesh(new THREE.CircleGeometry(r * 0.86, 40), lensMat(faceGlow, tint)); face.position.z = 0.002; head.add(face);
    // four barn doors hinged on a square frame round the face, opened out by `doors` (radians from closed)
    const d = size * 1.02, leafW = d, leafH = size * 0.55;
    add(head, new THREE.BoxGeometry(d + 0.04, d + 0.04, 0.02), black, 0, 0, 0.02);
    for (let k = 0; k < 4; k++) {
      const hinge = new THREE.Group(); hinge.rotation.z = k * Math.PI / 2; hinge.position.z = 0.03; head.add(hinge);
      const pivot = new THREE.Group(); pivot.position.y = d / 2; pivot.rotation.x = (Math.PI / 2 - doors) * (k % 2 ? 0.9 : 1); hinge.add(pivot);
      add(pivot, new THREE.BoxGeometry(leafW * (k % 2 ? 0.8 : 1), leafH * (k % 2 ? 0.7 : 1), 0.006), black, 0, leafH / 2, 0);
    }
    // the yoke: a U from the stand's spigot round the body's sides
    const yoke = new THREE.Group(); yoke.position.copy(p); g.add(yoke);
    const yo = new THREE.Vector3().subVectors(t, p); yoke.rotation.y = Math.atan2(yo.x, yo.z);
    for (const s of [-1, 1]) add(yoke, new THREE.BoxGeometry(0.025, r * 2.1, 0.05), black, s * (r + 0.05), -r * 0.45, -L * 0.45);
    add(yoke, new THREE.BoxGeometry(2 * r + 0.13, 0.03, 0.05), black, 0, -r * 1.5, -L * 0.45);
    support(g, new THREE.Vector3(p.x, p.y - r * 1.5, p.z), { stand, hang });
    return g;
  }

  // an LED panel: a thin housing with its diffuser looking down +z, a yoke, soft barn doors (four leaves, short)
  function panel(light, { w = 0.6, h = 0.3, faceGlow = 8, tint = [1.0, 0.98, 0.95], cols = 16, rows = 8, doors = 0.9, stand = false, hang = 0, depth = 0.07 } = {}) {
    const g = new THREE.Group(); g.name = 'fixture:panel';
    const p = posOf(light), t = aimOf(light), head = new THREE.Group();
    head.position.copy(p);
    if (t) head.lookAt(t); else head.quaternion.copy(light.quaternion);
    g.add(head);
    add(head, new THREE.BoxGeometry(w + 0.04, h + 0.04, depth), body, 0, 0, -depth / 2 - 0.004);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), diffMat(faceGlow, tint, cols, rows)); face.position.z = 0.001; head.add(face);
    for (let k = 0; k < 4; k++) {
      const horiz = k % 2 === 0, len = horiz ? w : h, off = horiz ? h / 2 + 0.02 : w / 2 + 0.02;
      const hinge = new THREE.Group(); hinge.rotation.z = k * Math.PI / 2; head.add(hinge);
      const pivot = new THREE.Group(); pivot.position.set(0, horiz ? off : off, 0.005); pivot.rotation.x = Math.PI / 2 - doors; hinge.add(pivot);
      add(pivot, new THREE.BoxGeometry(horiz ? len : len, Math.min(w, h) * 0.35, 0.004), black, 0, Math.min(w, h) * 0.175, 0);
    }
    const yoke = new THREE.Group(); yoke.position.copy(p); yoke.quaternion.copy(head.quaternion); g.add(yoke);
    for (const s of [-1, 1]) add(yoke, new THREE.BoxGeometry(0.02, h * 0.9, 0.04), black, s * (w / 2 + 0.05), 0, -depth);
    add(yoke, new THREE.BoxGeometry(w + 0.12, 0.025, 0.04), black, 0, -h * 0.45, -depth);
    support(g, new THREE.Vector3(p.x, p.y - h * 0.55, p.z), { stand, hang });
    return g;
  }
  return { fresnel, panel };
}
