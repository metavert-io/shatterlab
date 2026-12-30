// BONDS' stations on their own in the lab, for stills and timing: ?station=wall|sheet, ?data=<folder under data/bonds/>
// (default the station's id), ?t=<s> (baked, held at that time), ?live&speed=<m/s> (fire live), ?slow=<sim s per real s
// live, default 1/100>, ?rate=<sim s per real s> (play baked), ?cam=x,y,z,tx,ty,tz[,fov], ?dy=, ?dz= (move the aim), ?plain
// (the look without the photographed textures and studio, for comparison).
// window.__bonds: { ready, t, ms, worst, frames, setT(t), stats() }
import * as TSL from 'three/tsl';
import { createApp, params } from '../stage/app.js';
import { buildSet } from '../stage/set.js';
import { lab } from '../shared/lab.js';
import { stations } from './index.js';
import { usePlain } from './look.js';
if (params.has('plain')) usePlain();

// (a station STAGE has not placed yet, the Press's: a bed 0.8 m up beside the line, shot from the camera side)
const PRESS = { 'press-can': 'can', 'press-panel': 'press-panel', tear: 'tear-paper' }, SPOT = { beam: { centre: [11.6, 0.42, 1.2], shot: { look: [11.6, 0.42, 1.2], distance: 1.6, azimuth: 25, elevation: 14, fov: 32 } }, wreck: { centre: [12.6, 0, 3.2], shot: { look: [12.6, 0.7, 3.2], distance: 4.2, azimuth: 20, elevation: 10, fov: 34 } }, tear: { centre: [11.6, 0.9, 2.4], shot: { look: [11.6, 0.9, 2.4], distance: 1.0, azimuth: -55, elevation: 8, fov: 34 } }, racking: { centre: [12.9, 0, 1.6], shot: { look: [12.9, 0.85, 1.6], distance: 3.2, azimuth: 8, elevation: 8, fov: 32 } } };
const id = params.get('station') ?? 'wall', data = params.get('data') ?? PRESS[id] ?? id;
const station = lab.stations.find(s => s.id === id) ?? (SPOT[id] && { id, role: 'BONDS', ...SPOT[id] }) ?? { id, role: 'BONDS', centre: [11.6, 0.8, 1.2], impact: [11.6, 0.9, 1.2], window: { entry: 11.3, exit: 11.9 }, target: { size: [0.1, 0.2, 0.1], base: 0.8 },
  shot: { look: [11.6, 0.88, 1.2], distance: 0.55, azimuth: 30, elevation: 12, fov: 30 } };
const S = station.shot, az = S.azimuth * Math.PI / 180, el = S.elevation * Math.PI / 180;
const pos = [S.look[0] + Math.sin(az) * Math.cos(el) * S.distance * -1, S.look[1] + Math.sin(el) * S.distance, S.look[2] + Math.cos(az) * Math.cos(el) * S.distance];
const app = await createApp({ title: 'Shatterlab bonds', exposure: 1.0, bloom: { strength: 0.32, threshold: 4.0, radius: 0.3 }, camera: { fov: S.fov, pos, target: S.look } });
const { THREE, scene, renderer, camera } = app;
// the page's look (main.js): its studio turned as the page turns it, the set's photographed maps, the exposure metered off
// the key (where fetched; ?plain changes only BONDS's own materials)
const { materialMaps, studioEnvironment } = await import('../shared/assets.js');
const env = await studioEnvironment(THREE, renderer);
if (env) { scene.environment = env; scene.environmentIntensity = 0.8; scene.environmentRotation.set(0, -0.9, 0); }
const setMaps = Object.fromEntries(await Promise.all([['floor', [5, 5]], ['board', [8, 3]], ['paint', [1, 1]]].map(async ([n, rep]) => [n, await materialMaps(THREE, n, { repeat: rep })])));
const set = buildSet(THREE, scene, lab, { maps: setMaps });
renderer.toneMappingExposure = set.meter.exposure;
const mod = stations.find(s => s.ids.includes(id)), live = params.has('live');
const ball = new THREE.Mesh(new THREE.SphereGeometry(lab.ball.diameter / 2, 48, 32), new THREE.MeshStandardNodeMaterial({ color: 0xcfd3d6, metalness: 1, roughness: 0.12 }));
ball.castShadow = true; scene.add(ball);
const ctx = { THREE, TSL, scene, renderer, camera, station, lab, mode: live ? 'live' : 'baked', dataUrl: `../../data/bonds/${data}/`, quality: live ? 'live' : 'film' };
const speed = params.num('speed', 40);
const ballIn = station.window ? { t: 0, p: [station.window.entry, station.impact[1] + params.num('dy', 0), station.impact[2] + params.num('dz', 0)], v: [speed, 0, 0] } : null;
const inst = mod.create(ctx, live ? { projectile: { kind: 'sphere', diameter: lab.ball.diameter, mass: lab.ball.mass, material: 'steel' }, ballIn } : {});
scene.add(inst.group);
app.status('Loading BONDS…');
await inst.warm(renderer, camera);
await renderer.compileAsync(scene, camera);
app.finish();
let t = params.num('t', 0);
const rate = params.num('rate', 0), slow = params.num('slow', 0.01);
const state = (window.__bonds = { ready: true, t, ms: 0, worst: 0, frames: 0, events: 0 });
state.setT = v => { t = v; };
state.stats = () => inst.stats();
// (the frame's whole cost, CPU and GPU: n frames rendered back to back, each waited for on the GPU's queue; ms a frame)
state.bench = async (n = 60) => { const q = renderer.backend.device?.queue; if (!q) return null; await q.onSubmittedWorkDone(); const t0 = performance.now(); for (let i = 0; i < n; i++) { renderer.render(scene, camera); await q.onSubmittedWorkDone(); } return +((performance.now() - t0) / n).toFixed(2); };
state.info = () => { const r = renderer.info.render; return { calls: r.drawCalls ?? r.calls, frameCalls: r.frameCalls, triangles: r.triangles }; };
// the press's platen and bed, as plain slabs (STAGE draws the real press), placed from inst.press
let platen = null;
if (inst.press && !inst.press.horizontal) {
  const m = new THREE.MeshStandardNodeMaterial({ color: 0x2a2d31, metalness: 0.8, roughness: 0.4 });
  platen = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.04, 0.3), m); platen.castShadow = true; scene.add(platen);
  const bedM = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.04, 0.3), m); bedM.position.set(station.centre[0], station.centre[1] - 0.02, station.centre[2]); scene.add(bedM);
}
app.start(({ dt }) => {
  if (live) { const d = 1 / 60 * slow; inst.step(d); t += d; }
  else { if (rate) t += dt * rate; inst.pose(t); }
  if (platen && !inst.press.horizontal) { platen.position.set(station.centre[0], inst.press.platenY(t) + 0.02, station.centre[2]); state.force = inst.press.force(t); state.travel = inst.press.travel(t); state.duration = inst.duration; }
  const b = inst.ball(t); if (b) ball.position.set(...b.p); else ball.position.set(0, -10, 0);
  const st = inst.stats(); state.t = t; state.ms = st.ms; state.frames++; if (state.frames > 30) state.worst = Math.max(state.worst, st.ms);
  state.events = inst.events(0, t + 1).length; state.ballOut = inst.ballOut ? JSON.stringify(inst.ballOut).slice(0, 120) : null;
});
