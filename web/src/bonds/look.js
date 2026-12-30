// BONDS' materials' shared look. The lab has no environment map, so a metal shows only its highlights from the few lights and
// reads dark; BONDS's metals reflect a small studio of their own instead (studioEnv: a dark room with two long softboxes
// overhead and one at the side, as a product shoot lights metal), and its masonry and concrete keep a little of the room's
// bounced light on faces turned from the key (ambient, a share of their colour), so a wall's back face is brick, not black.
// The studio is the page's photographed one when it was fetched (web/src/shared/assets.js: studioEnvironment, Poly Haven's
// monochrome_studio_02 with its walls dimmed, the same dark room and softboxes): warmStudio loads it and gives it to every
// material that asked for the studio; without it, the small studio drawn here.
// (the shared loader imported dynamically, as every role's module does: a module of its own in the build). Turned as the
// page turns its own studio (scene.environmentRotation), so BONDS's metals catch the strips where the page put them.
let env = null, drawn = null, photo = false, plain = false, page = null;
// (the look before the photographs, for comparison stills: preview.html?plain)
export const usePlain = () => { plain = true; };
export const isPlain = () => plain;
const users = new Set();
const turn = m => { if (photo && page?.environment === env && m.envMapRotation) m.envMapRotation.copy(page.environmentRotation); };
export function studioEnv(THREE, material) {
  if (material) { users.add(material); turn(material); }
  if (env) return env;
  const W = 256, H = 128, d = new Float32Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / W, v = y / H, i = (y * W + x) * 4;
    // the room: darker below the horizon, a little lighter above
    let c = v < 0.5 ? 0.09 + 0.05 * v : 0.05 + 0.06 * (1 - v);
    // two softboxes overhead, long across the shot, and one tall at the side
    if (v < 0.3 && v > 0.12 && ((u > 0.18 && u < 0.32) || (u > 0.62 && u < 0.76))) c = 3.2;
    if (v > 0.3 && v < 0.62 && u > 0.44 && u < 0.5) c = 2.0;
    d[i] = c; d[i + 1] = c * 0.98; d[i + 2] = c * 0.95; d[i + 3] = 1;
  }
  env = drawn = new THREE.DataTexture(d, W, H, THREE.RGBAFormat, THREE.FloatType);
  env.mapping = THREE.EquirectangularReflectionMapping; env.needsUpdate = true;
  return env;
}
// which studio the metals reflect: 'photographed' or 'drawn'
export const studioKind = () => (photo ? 'photographed' : 'drawn');
// a metal: brushed (rough along, so its highlights spread) and reflecting the studio
// (physical: a MeshPhysicalNodeMaterial, for a clearcoat over paint)
export function metal(THREE, { color = 0xd8dce1, roughness = 0.3, metalness = 1, envMapIntensity = 1, physical = false } = {}) {
  const m = new (physical ? THREE.MeshPhysicalNodeMaterial : THREE.MeshStandardNodeMaterial)({ color, roughness, metalness, side: THREE.DoubleSide });
  m.envMap = studioEnv(THREE, m); m.envMapIntensity = envMapIntensity;
  return m;
}
// the room's bounce on a diffuse surface: emissive at this share of its colour node
export const AMBIENT = 0.07;
// The studio's prefiltered (PMREM) maps are made the first time a material that reflects it is drawn: done here once,
// offscreen, under the loading bar (each module's warm awaits it), so it never costs a frame of the tour
let warmed = null;
export function warmStudio(THREE, renderer, scene = null) {
  if (scene) page = scene;
  if (warmed) return warmed;
  warmed = (async () => {
    const { studioEnvironment } = await import('../shared/assets.js');
    const hdr = plain ? null : await studioEnvironment(THREE, renderer).catch(() => null);
    if (hdr) { env = hdr; photo = true; for (const m of users) { m.envMap = hdr; turn(m); m.needsUpdate = true; } drawn?.dispose(); }
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(40, 1, 0.01, 10), target = new THREE.RenderTarget(8, 8);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 8), metal(THREE)); ball.position.set(0, 0, -2); scene.add(ball);
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(target); renderer.render(scene, cam); renderer.setRenderTarget(prev);
    ball.geometry.dispose(); ball.material.dispose(); target.dispose();
  })();
  return warmed;
}
