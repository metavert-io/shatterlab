// The SOLIDS stations on their own in the lab, for stills, timing and console checks: ?station=<id>, ?t=<s> (baked, held at
// that time), ?rate=<sim s per real s> (play baked), ?live&speed=<m/s>&slow=<sim s per frame at 60 fps> (fire live).
// window.__solids: { ready, t, setT(t), stats(), ms, worst, costs }
import * as TSL from 'three/tsl';
import { createApp, params } from '../stage/app.js';
import { buildSet } from '../stage/set.js';
import { lab } from '../shared/lab.js';
import { stations } from './index.js';

const id = params.get('station') ?? 'concrete', station = lab.stations.find(s => s.id === id);
const S = station.shot, az = S.azimuth * Math.PI / 180, el = S.elevation * Math.PI / 180;
const pos = [S.look[0] + Math.sin(az) * Math.cos(el) * S.distance * -1, S.look[1] + Math.sin(el) * S.distance, S.look[2] + Math.cos(az) * Math.cos(el) * S.distance];
const app = await createApp({ title: 'Shatterlab solids', camera: { fov: S.fov, pos, target: S.look } });
const { THREE, scene, renderer, camera } = app;
buildSet(THREE, scene, lab);
const mod = stations.find(s => s.ids.includes(id)), live = params.has('live');
const ball = new THREE.Mesh(new THREE.SphereGeometry(lab.ball.diameter / 2, 48, 32), new THREE.MeshStandardNodeMaterial({ color: 0xcfd3d6, metalness: 1, roughness: 0.12 }));
ball.castShadow = true; scene.add(ball);
const speed = params.num('speed', station.nominal.speedIn), a = lab.cannon.aim;
// (?near: the ball starts 3 cm short of the target, so a live run gets to the hit at once)
const x0 = params.has('near') ? station.centre[0] + station.target.min[0] - 0.03 - lab.ball.diameter / 2 : station.window.entry;
const ballIn = { t: 0, p: [x0, station.impact[1], station.impact[2]], v: [a[0] * speed, 0, a[2] * speed] };
const ctx = { THREE, TSL, scene, renderer, camera, station, lab, mode: live ? 'live' : 'baked', dataUrl: `../../data/solids/${id}/`, quality: live ? 'live' : 'film' };
const inst = mod.create(ctx, live ? { projectile: { kind: 'ball', diameter: lab.ball.diameter, mass: lab.ball.mass, material: 'steel' }, ballIn } : {});
scene.add(inst.group);
app.status('Loading the solids…');
await inst.warm(renderer, camera);
await renderer.compileAsync(scene, camera);
app.finish();
let t = params.num('t', 0); const rate = params.num('rate', 0);
const state = (window.__solids = { ready: true, ms: 0, worst: 0, t, costs: [] });
state.setT = v => { t = v; state.t = v; };
state.stats = () => inst.stats();
app.start(({ dt }) => {
  if (live) { const d = params.num('slow', 0.002) / 60; inst.step(d); t += d; }
  else { if (rate) t += dt * rate; inst.pose(t); }
  const b = inst.ball(t); if (b) ball.position.set(...b.p); else ball.position.set(0, -10, 0);
  state.t = t; const st = inst.stats(); state.ms = st.ms; state.worst = Math.max(state.worst, st.ms); if (state.costs.length < 2000) state.costs.push(+st.ms.toFixed(2));
});
