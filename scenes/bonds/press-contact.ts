// BONDS' Press as the page draws it: nothing of the can or the steel panel inside the platen or the press's bed. The two
// stations are built with web/src/bonds/press.js itself (the plain look, no GPU: a renderer that draws nothing) and posed
// at every stored frame of their bakes (web/public/data/bonds/can/, press-panel/), halfway between each pair, before the
// platen meets the item and after the run ends (the platen held); every drawn vertex of the item (the shell, and for the
// can its rolled rim, its lid and its heel) is measured against the platen's face where the page puts it
// (inst.press.platenY(t): PROPS' press moves its platen there, web/src/props/press.js put(y)) and the bed's top (the
// station's centre). The limit, 0.3 mm, is above the int16 rounding of the bakes' positions (a few micrometres): the
// shell's clamped edges ride on the plates; anything drawn round them must not reach into either.
//   npm test   (or: node --import ./tools/register.mjs tools/scene-checks.mjs scenes/bonds)
import { graph } from 'daedala';
import { readFileSync, existsSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { usePlain } from '../../web/src/bonds/look.js';
import { createPressStation } from '../../web/src/bonds/press.js';

const LIMIT = 0.0003;   // m
const lab = JSON.parse(readFileSync(new URL('../../web/src/shared/lab.json', import.meta.url), 'utf8'));
const pub = new URL('../../web/public/', import.meta.url);
const keep = ({ params, detail }: any) => { detail.bonds = params.r; return { P: [0, 0, 0] }; };

async function station(id: string, kind: string) {
  const st = lab.stations.find((s: any) => s.id === id);
  if (!existsSync(new URL(st.data + 'meta.json', pub))) return { missing: id };
  const inst: any = createPressStation({ THREE, TSL, station: st, dataUrl: st.data, scene: new THREE.Scene() }, {}, kind);
  const renderer = { compileAsync: async () => {}, getRenderTarget: () => null, setRenderTarget() {}, render() {} };
  await inst.warm(renderer, new THREE.PerspectiveCamera());
  const meta = JSON.parse(readFileSync(new URL(st.data + 'meta.json', pub), 'utf8'));
  const gap = meta.approach ?? 0, speed = inst.press.speed, bedY = st.centre[1], T = meta.travel;
  const times = [0, inst.duration + 1];
  for (let f = 0; f < meta.frames; f++) { times.push((gap + T[f]) / speed); if (f + 1 < meta.frames) times.push((gap + (T[f] + T[f + 1]) / 2) / speed); }
  const meshes: any[] = []; inst.group.traverse((o: any) => { if (o.isMesh) meshes.push(o); });
  const parts: any = {}, v = new THREE.Vector3();
  let platen = -1, bed = -1, worstPlaten = '', worstBed = '';
  for (const t of times) {
    inst.pose(t); inst.group.updateMatrixWorld(true);
    const face = inst.press.platenY(t);
    meshes.forEach((o, k) => {
      const P = o.geometry.attributes.position, name = o.name || `${k}:${o.geometry.type}`;
      let up = -1, dn = -1;
      for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld); up = Math.max(up, v.y - face); dn = Math.max(dn, bedY - v.y); }
      const w = parts[name] ??= { platenMm: -1e6, bedMm: -1e6 };
      w.platenMm = Math.max(w.platenMm, +(up * 1000).toFixed(3)); w.bedMm = Math.max(w.bedMm, +(dn * 1000).toFixed(3));
      if (up > platen) { platen = up; worstPlaten = `${name} at ${t.toFixed(3)} s`; }
      if (dn > bed) { bed = dn; worstBed = `${name} at ${t.toFixed(3)} s`; }
    });
  }
  inst.dispose();
  return { parts: meshes.length, poses: times.length, platenMm: +(platen * 1000).toFixed(3), bedMm: +(bed * 1000).toFixed(3), worstPlaten, worstBed, detail: JSON.stringify(parts) };
}

// (press.js fetches its bake: read from web/public here, and the page's own fetch put back for the scenes after this one)
const fetch0 = globalThis.fetch;
let can: any, panel: any;
try {
  (globalThis as any).fetch = async (u: string) => { const b = readFileSync(new URL(u, pub)); return { ok: true, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), json: async () => JSON.parse(b.toString('utf8')) }; };
  usePlain();
  can = await station('press-can', 'can');
  panel = await station('press-panel', 'panel');
} finally { globalThis.fetch = fetch0; }

export default graph('bonds-press', g => {
  const lim = LIMIT * 1000;
  const c = g.generate('can', { code: keep, params: { r: { missing: "", ...can, limit: lim } } });
  g.assert('can_clear_of_the_plates', c, { expect: ['detail.bonds.parts >= 4', 'detail.bonds.platenMm <= detail.bonds.limit', 'detail.bonds.bedMm <= detail.bonds.limit'], values: ['detail.bonds.platenMm', 'detail.bonds.worstPlaten', 'detail.bonds.bedMm', 'detail.bonds.worstBed', 'detail.bonds.missing', 'detail.bonds.detail'] });
  const p = g.generate('panel', { code: keep, params: { r: { missing: "", ...panel, limit: lim } } });
  g.assert('panel_clear_of_the_plates', p, { expect: ['detail.bonds.parts >= 1', 'detail.bonds.platenMm <= detail.bonds.limit', 'detail.bonds.bedMm <= detail.bonds.limit'], values: ['detail.bonds.platenMm', 'detail.bonds.worstPlaten', 'detail.bonds.bedMm', 'detail.bonds.worstBed', 'detail.bonds.missing', 'detail.bonds.detail'] });
});
