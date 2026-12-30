// The page's photographed materials and its studio light, from Poly Haven (CC0; fetched and packed by
// tools/fetch-assets.mjs from tools/assets/<role>.json into web/public/assets/). For every role:
//
//   import { materialMaps, studioEnvironment } from '../shared/assets.js';
//   const m = await materialMaps(THREE, 'floor', { repeat: [6, 6] });   // { map, normalMap, orm, disp } (null if not fetched; disp only when maps names it)
//   material.map = m.map; material.normalMap = m.normalMap; material.aoMap = m.orm; material.roughnessMap = m.orm; ...
//   (orm: R ambient occlusion, G roughness, B metalness: three.js reads each map's own channel)
//   const env = await studioEnvironment(THREE, renderer);               // the studio's prefiltered (PMREM) environment
//   material.envMap = env;   (or leave scene.environment, which STAGE sets, to light everything without its own)
//
// A material whose maps were not fetched (no web/public/assets/, a fresh clone) gets null for each and keeps its own look:
// the page never fails for want of a texture. Textures are cached by name: every caller shares the same GPU copy.
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { loadMap } from '../props/ktx2.js';   // (PROPS's KTX2: the .ktx2 beside a map where encoded)

const BASE = (import.meta.env?.BASE_URL ?? '/') + 'assets/';
const cache = new Map();
const exists = url => fetch(url, { method: 'HEAD' }).then(r => r.ok && !(r.headers.get('content-type') ?? '').includes('html')).catch(() => false);

// a material's maps by its name in tools/assets/*.json; repeat in tiles over the mesh's UVs; maps: which to load (a map
// not loaded costs no GPU memory: a 2k map is 21 MB with its mips, a 1k 5 MB; ok says whether the material was fetched)
export async function materialMaps(THREE, name, { repeat = [1, 1], anisotropy = 8, maps = ['color', 'normal', 'orm'] } = {}) {
  const key = `${name}|${repeat}|${maps}`;
  if (cache.has(key)) return cache.get(key);
  const p = (async () => {
    const loader = new THREE.TextureLoader();
    const one = async (kind, srgb) => {
      if (!maps.includes(kind)) return null;
      const url = `${BASE}textures/${name}_${kind}.webp`;
      if (!(await exists(url))) return null;
      const t = await loadMap(THREE, url);
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); t.anisotropy = anisotropy;
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.name = `${name}_${kind}`;
      return t;
    };
    const [map, normalMap, orm, disp] = await Promise.all([one('color', true), one('normal', false), one('orm', false), one('disp', false)]);
    return { map, normalMap, orm, disp, ok: !!(map || normalMap || orm) };
  })();
  cache.set(key, p);
  return p;
}

// every load asked for so far, finished (and any asked for while waiting): the page waits on this under the loading bar
// before it warms its pipelines, so that a station's maps, applied when they arrive, are in its materials when they are
// compiled and their textures uploaded, not on the first frame that shows them
export async function settled() {
  let n = -1;
  while (n !== cache.size) { n = cache.size; await Promise.allSettled([...cache.values()]); await new Promise(r => setTimeout(r, 0)); }
}

// the studio: the HDRI prefiltered for image-based light and reflections. lights: how much of the room's walls and floor
// to keep (1 = as photographed; less keeps only the light sources bright, a dark studio's softboxes against black, so
// glass and metal reflect the lights and not a white room). Shared: one PMREM for the page.
// top: a soft box added overhead (a high-speed shoot's top light), so pieces lying on the floor and the tops of things
// catch a highlight from above: { elevation: [lo, hi] degrees above the horizon, longitude: [lo, hi] degrees, radiance
// as a share of the brightest light in the photograph }; null for the photograph alone
export async function studioEnvironment(THREE, renderer, { name = 'studio', lights = 0.16, knee = 1.5, top = { elevation: [62, 80], longitude: [-35, 35], radiance: 0.35 } } = {}) {
  const key = `env|${name}|${lights}|${knee}|${JSON.stringify(top)}`;
  if (cache.has(key)) return cache.get(key);
  const p = (async () => {
    const url = `${BASE}hdri/${name}.hdr`;
    if (!(await exists(url))) return null;
    const tex = await new HDRLoader().setDataType(THREE.FloatType).loadAsync(url);
    // (below the knee, a pixel's light is the room's walls: scaled down; above it, the light sources, kept)
    const d = tex.image.data;
    for (let i = 0; i < d.length; i += 4) {
      const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      const k = l >= knee ? 1 : lights + (1 - lights) * Math.max(0, (l - knee * 0.5) / (knee * 0.5));
      d[i] *= k; d[i + 1] *= k; d[i + 2] *= k;
    }
    if (top) {
      const W = tex.image.width, H = tex.image.height;
      let peak = 0; for (let i = 0; i < d.length; i += 4) peak = Math.max(peak, 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
      const L = peak * top.radiance;
      for (let r = 0; r < H; r++) {
        const el = 90 - (r + 0.5) / H * 180; if (el < top.elevation[0] || el > top.elevation[1]) continue;
        for (let c = 0; c < W; c++) {
          const lon = (c + 0.5) / W * 360 - 180; if (lon < top.longitude[0] || lon > top.longitude[1]) continue;
          const i = (r * W + c) * 4; d[i] = Math.max(d[i], L); d[i + 1] = Math.max(d[i + 1], L * 0.98); d[i + 2] = Math.max(d[i + 2], L * 0.95);
        }
      }
    }
    tex.needsUpdate = true;
    tex.mapping = THREE.EquirectangularReflectionMapping;
    const pm = new THREE.PMREMGenerator(renderer);
    const env = pm.fromEquirectangular(tex);   // (the renderer is initialised before any station loads)
    tex.dispose(); pm.dispose();
    env.texture.name = `studio:${name}`;
    return env.texture;
  })();
  cache.set(key, p);
  return p;
}
