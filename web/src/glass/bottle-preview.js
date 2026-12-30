// The burst test (a bottle of water hung in its frame) on its own in the lab: ?t=<s> (held at that time), ?rate=<sim s per real s> (play),
// ?cam=x,y,z,tx,ty,tz[,fov], ?backlight (a softbox behind it). The frame stands where the bake put it (meta.at).
// window.__glass: { ready, setT(t), stats(), ms }
import * as TSL from 'three/tsl';
import { createApp, params } from '../stage/app.js';
import { buildSet } from '../stage/set.js';
import { lab } from '../shared/lab.js';
import { bottleStation } from './bottle.js';

const dataUrl = '../../data/glass/bottle/';
const meta = await (await fetch(dataUrl + 'meta.json')).json();
const B = meta.base, look = [B[0], B[1] + 0.13, B[2]];
const app = await createApp({ title: 'Shatterlab: the bottle', camera: { fov: 32, pos: [B[0] + 0.32, B[1] + 0.34, B[2] + 0.95], target: [B[0], B[1] + 0.09, B[2]] } });
const { THREE, scene, renderer, camera } = app;
buildSet(THREE, scene, lab);
// (the frame stands away from the Gauntlet's lights: a hard key of its own, from the front and above, and a soft fill;
// made once, never switched)
const key = new THREE.SpotLight(0xfff4e8, 60, 6, 0.5, 0.35, 1.6); key.position.set(B[0] + 0.9, B[1] + 1.6, B[2] + 1.4); key.target.position.set(B[0], B[1] + 0.1, B[2]); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); scene.add(key, key.target);
const fill = new THREE.PointLight(0xdfe8ff, 2.5, 4); fill.position.set(B[0] - 1.0, B[1] + 0.6, B[2] + 0.9); scene.add(fill);
if (params.has('backlight')) {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const d = TSL.length(TSL.uv().sub(0.5).mul(TSL.vec2(1.0, 1.25)));
  m.colorNode = TSL.vec3(1.0, 0.99, 0.97).mul(TSL.float(params.num('backlight', 0.9) || 0.9)).mul(TSL.smoothstep(0.75, 0.15, d).mul(0.75).add(0.25));
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.1), m); panel.position.set(B[0], B[1] + 0.3, B[2] - 0.7); scene.add(panel);
}
const inst = bottleStation.create({ THREE, TSL, scene, renderer, camera, station: { id: 'bottle' }, lab, mode: 'baked', dataUrl, quality: 'film', ownStudio: params.has('ownstudio') }, { particles: params.has('particles') });
scene.add(inst.group);
app.status('Loading the bottle…');
await inst.warm(renderer, camera);
await renderer.compileAsync(scene, camera);
app.finish();
let t = params.num('t', 0); const rate = params.num('rate', 0);
const state = (window.__glass = { ready: true, ms: 0, worst: 0, t, setT: v => { t = v; state.t = v; }, stats: () => inst.stats(), inst });
app.start(({ dt }) => { if (rate) t += dt * rate; inst.pose(t); state.t = t; const st = inst.stats(); state.ms = st.ms; state.worst = Math.max(state.worst, st.ms); });
