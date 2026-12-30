// The glass stations on their own in the lab, for stills and timing: ?station=annealed|tempered|laminated, ?t=<s> (baked,
// held at that time), ?live&speed=<m/s> (fire live), ?rate=<sim s per real s> (play), ?cam=x,y,z,tx,ty,tz[,fov].
// window.__glass: { ready, setT(t), fire(speed), stats(), ms }
import * as TSL from 'three/tsl';
import { createApp, params } from '../stage/app.js';
import { buildSet } from '../stage/set.js';
import { lab } from '../shared/lab.js';
import { stations } from './index.js';

const id = params.get('station') ?? 'annealed', station = lab.stations.find(s => s.id === id);
const S = station.shot, az = S.azimuth * Math.PI / 180, el = S.elevation * Math.PI / 180;
const pos = [S.look[0] + Math.sin(az) * Math.cos(el) * S.distance * -1, S.look[1] + Math.sin(el) * S.distance, S.look[2] + Math.cos(az) * Math.cos(el) * S.distance];
const app = await createApp({ title: 'Shatterlab glass', camera: { fov: S.fov, pos, target: S.look } });
const { THREE, scene, renderer, camera } = app;
buildSet(THREE, scene, lab);
const mod = stations.find(s => s.ids.includes(id));
// ?backlight: a backlit softbox behind the glass (as STAGE's set puts there), brighter in its middle
if (params.has('backlight')) {
  const { uv, vec3, float, smoothstep, length } = TSL;
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const d = length(uv().sub(0.5).mul(TSL.vec2(1.0, 1.25)));
  m.colorNode = vec3(1.0, 0.99, 0.97).mul(float(params.num('backlight', 2.2) || 2.2)).mul(smoothstep(0.75, 0.15, d).mul(0.75).add(0.25));
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.3), m);
  // (behind the glass from the camera: beyond the pane, or on the cannon's side for a view of the back face, &behind=front)
  const side = params.get('behind') === 'front' ? -1 : 1;
  panel.rotation.y = -Math.PI / 2; panel.position.set(station.centre[0] + 0.5 * side, station.centre[1], station.centre[2]);
  scene.add(panel);
}
const live = params.has('live');
const ballMat = new THREE.MeshStandardNodeMaterial({ color: 0xcfd3d6, metalness: 1, roughness: 0.12 });
const ball = new THREE.Mesh(new THREE.SphereGeometry(lab.ball.diameter / 2, 48, 32), ballMat); ball.castShadow = true; scene.add(ball);
// ?hdri=<url>: a photographed studio (an equirectangular .hdr) as the page's environment, as STAGE's lab will give it
let env = null;
if (params.get('hdri')) {
  const { HDRLoader } = await import('three/addons/loaders/HDRLoader.js');
  env = await new HDRLoader().setDataType(THREE.FloatType).loadAsync(params.get('hdri'));
  env.mapping = THREE.EquirectangularReflectionMapping;
  if (params.has('hdriScene')) { scene.environment = env; scene.environmentIntensity = params.num('hdriScene', 1); }
}
const ctxOf = mode => ({ THREE, TSL, scene, renderer, camera, station, lab, mode, env, ownStudio: params.has('ownstudio'), plainGlass: params.has('plain'), surfaceStrength: params.num('film', 1), dataUrl: `../../data/glass/${id}/`, shot: 'gauntlet', quality: mode === 'live' ? 'live' : 'film' });
let inst = null, t = params.num('t', 0), rate = params.num('rate', 0);
const state = (window.__glass = { ready: false, ms: 0, worst: 0, t });
async function make(mode, speed) {
  if (inst) { scene.remove(inst.group); inst.dispose(); }
  const s = speed ?? station.nominal.speedIn, a = lab.cannon.aim;
  const ballIn = { t: 0, p: [station.window.entry, station.impact[1] + (params.num('dy', 0)), station.impact[2] + params.num('dz', 0)], v: [a[0] * s, a[1] * s * 0, a[2] * s] };
  inst = mod.create(ctxOf(mode), mode === 'live' ? { projectile: { kind: 'ball', diameter: lab.ball.diameter, mass: lab.ball.mass, material: 'steel' }, ballIn } : {});
  scene.add(inst.group);
  await inst.warm(renderer, camera);
  t = mode === 'live' ? 0 : t;
}
app.status('Loading the glass…');
await make(live ? 'live' : 'baked', params.num('speed', undefined));
// ?hide=glass-cracks,glass-dust,...: leave parts out from the start (for timing which part costs what; never at run time)
if (params.get('hide')) { const off = params.get('hide').split(','); inst.group.traverse(o => { if (off.includes(o.name)) o.visible = false; }); }
await renderer.compileAsync(scene, camera);
app.finish();
state.ready = true; state.scene = scene;
state.setT = v => { t = v; state.t = v; };
state.fire = async speed => { await make('live', speed); };
state.stats = () => inst.stats();
app.start(({ dt }) => {
  if (live || inst.step && !inst.pose) { }
  if (params.has('live')) { const d = rate ? dt * rate : 1 / 60 * params.num('slow', 0.001); inst.step(d); t += d; }
  else { if (rate) t += dt * rate; inst.pose(t); }
  const b = inst.ball(t); if (b) ball.position.set(...b.p); else ball.position.set(0, -10, 0);
  { const now = performance.now(); if (state.last && now - state.last > 60) (state.slow ??= []).push({ t: +t.toFixed(5), ms: Math.round(now - state.last) }); state.last = now; }
  state.t = t; const st = inst.stats(); state.ms = st.ms; state.worst = Math.max(state.worst, st.ms); (state.costs ??= []).length < 400 && state.costs.push(+st.ms.toFixed(1));
});
