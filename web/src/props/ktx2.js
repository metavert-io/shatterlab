// GPU-compressed maps: a map that tools/props/ktx2.mjs encoded (Basis Universal, mipmapped, beside its .webp) loads as a
// compressed texture, transcoded to what the GPU takes: colour and ORM maps (ETC1S) to ETC2 RGB, half a byte a pixel
// (else BC7, 1), normals (UASTC) to ASTC 4x4 or BC7, 1 byte a pixel, where the decoded webp takes 4. Which maps were
// encoded, and which are the same image as another (one download serves both), is the encoder's ktx2.json beside them,
// fetched once. Where there is no ktx2.json or no .ktx2, the transcoder fails, or the GPU takes none of those formats,
// the .webp loads as before: the page never fails for want of a compressed map.
//
//   useKtx2(renderer)                      once, after the renderer's init (the loader asks it which formats it takes)
//   const t = await loadMap(THREE, url)    url: the map's .webp; the same texture settings apply to either kind
//   ktx2Stats()                            { compressed, webp, bytes, formats }: how many loaded each way, the GPU bytes
//                                          of the compressed ones (three's renderer.info counts a compressed texture as
//                                          1 byte), and how many in each three.js format constant
// The encoded image is flipped vertically before encoding, so it lies as the webp does under TextureLoader's flipY.
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';

const BASE = (import.meta.env?.BASE_URL ?? '/') + 'assets/';
let loader = null;
const stats = { compressed: 0, webp: 0, bytes: 0, formats: {} };
const indexes = new Map(), loads = new Map();

export function useKtx2(renderer, { transcoder = `${BASE}basis/` } = {}) {
  if (loader) return loader;
  loader = new KTX2Loader().setTranscoderPath(transcoder).detectSupport(renderer);
  return loader;
}

// (Basis transcodes to these block formats; with none of them KTX2Loader would decode to plain RGBA, as large as the
// webp, so the webp is kept)
const gpuTakes = () => { const c = loader?.workerConfig; return !!c && !!(c.astcSupported || c.bptcSupported || c.etc2Supported); };

// a folder's ktx2.json, once ({} where there is none: a dev server's fallback page is not one)
const indexOf = dir => {
  if (!indexes.has(dir)) indexes.set(dir, fetch(`${dir}ktx2.json`).then(r => (r.ok && /json/.test(r.headers.get('content-type') ?? '') ? r.json() : {})).catch(() => ({})));
  return indexes.get(dir);
};

export async function loadMap(THREE, url) {
  const dir = url.slice(0, url.lastIndexOf('/') + 1), file = url.slice(dir.length);
  const e = gpuTakes() && file.endsWith('.webp') ? (await indexOf(dir))[file] : null;
  if (e?.mode || e?.same) {
    // (a map that is the same image as another loads that one's file: one download and one transcode, and each caller
    // its own texture, for its own repeat and wrapping)
    const k = dir + (e.same ?? file).replace(/\.webp$/, '.ktx2');
    const first = !loads.has(k);
    if (first) loads.set(k, loader.loadAsync(k));
    try {
      const t0 = await loads.get(k), t = first ? t0 : t0.clone();
      stats.compressed++; stats.bytes += (t.mipmaps ?? []).reduce((a, m) => a + (m.data?.byteLength ?? 0), 0);
      stats.formats[t.format] = (stats.formats[t.format] ?? 0) + 1;
      return t;
    } catch { /* (the webp below) */ }
  }
  stats.webp++;
  return new THREE.TextureLoader().loadAsync(url);
}

export const ktx2Stats = () => ({ ...stats, formats: { ...stats.formats } });
