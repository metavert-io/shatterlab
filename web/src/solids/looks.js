// SOLIDS' photographed materials: Poly Haven's (CC0; tools/assets/SOLIDS.json, fetched and packed by
// tools/fetch-assets.mjs) and how each station lays them on its target (daedala/nodes/fragments' maps): the board's side
// grain (its end grain stays drawn), the paver's cast face and the aggregate a break shows, the brick's face and the wet
// clay inside it, porcelain's bisque where it broke under its glaze; the ice is drawn (bubbles, frost). Without fetched
// assets (a fresh clone) every station keeps its drawn look.
//   const maps = await solidMaps(THREE, 'concrete', { min, max })   -> fragmentMaterial's maps, or null
import { linearMean } from 'daedala/nodes/fragments';

// each set's mean colour as packed (sRGB: magick ... -format '%[fx:mean.r] ...'), so its light and shade can be brought to
// the material's own measured colour
const MEAN = { solids_oak: [0.633, 0.495, 0.342], solids_paver: [0.479, 0.442, 0.370], solids_aggregate: [0.583, 0.559, 0.516], solids_brick: [0.417, 0.328, 0.295], solids_clay: [0.302, 0.268, 0.215], solids_bisque: [0.448, 0.354, 0.235] };
// how each station lays them: scale (m a tile), along (the texture axis the grain runs along), tint (the linear colour its
// mean is brought to) and chroma (how much of its own colour stays), normal (how much of its normal map); the brick's face
// is one brick of the wall photograph (rect, in its uv), stretched over each face of the brick
const LAY = {
  'wood-side': { outer: { name: 'solids_oak', scale: 1.0, along: 'v', tint: [0.72, 0.58, 0.39], chroma: 0.25, normal: 0.6 } },
  // (the oak in its own photographed colour: its mean, linear; a tint lighter than that read as pine)
  'wood-end': { outer: { name: 'solids_oak', scale: 0.6, along: 'v', tint: [0.36, 0.211, 0.098], chroma: 1, normal: 0.6 } },
  // (the paver: a cast concrete photographed at its own size (Poly Haven's gravel_concrete_04, 2 m a tile: its sand, fine
  // aggregate and pits as large as they are), brought to the paver's albedo, 0.34, and half its contrast (chosen: the photograph's
  // exposed aggregate read as granite on a cast face, which the mould leaves a skin of cement over); its breaks the aggregate inside it
  // (gravel_embedded_concrete, 2 m photographed, laid 1.4 m a tile so its stones come to a paver's, up to about 10 mm:
  // chosen), darker than the cast face, a quarter below it (chosen): the face is the cement-rich skin the mould leaves,
  // the break cuts through the stones)
  concrete: { outer: { name: 'solids_paver', scale: 2.0, tint: [0.34, 0.33, 0.31], chroma: 0.6, contrast: 0.5, normal: 0.8 }, inner: { name: 'solids_aggregate', scale: 1.4, tint: [0.255, 0.248, 0.233], chroma: 0.7, normal: 1 } },
  plate: { inner: { name: 'solids_bisque', scale: 0.25, normal: 0.5 } },
  brick: { outer: { name: 'solids_brick', box: true, rect: [0.205, 0.860, 0.372, 0.902], chroma: 1, normal: 0.8 }, inner: { name: 'solids_clay', scale: 0.15, normal: 0.7 } },
  // (drawn only: bubbles and frost)
  ice: {},
};
// (?nomaps on the page: the drawn looks, for comparing)
export async function solidMaps(THREE, id, box) {
  const lay = LAY[id]; if (!lay || new URLSearchParams(globalThis.location?.search ?? '').has('nomaps')) return null;
  // (the shared loader imported dynamically, as every role does: a module of its own in the build)
  const { materialMaps } = await import('../shared/assets.js');
  const out = {};
  for (const side of ['outer', 'inner']) {
    const L = lay[side]; if (!L) continue;
    const set = await materialMaps(THREE, L.name, { repeat: [1, 1] });
    if (!set?.ok) continue;
    out[side] = { ...L, set, mean: linearMean(MEAN[L.name]), ...(L.box ? { box } : {}) };
  }
  return out.outer || out.inner || !Object.keys(lay).length ? out : null;
}
