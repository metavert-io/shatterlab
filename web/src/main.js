// Shatterlab: the page. The lab (stage/set.js); the Gauntlet's stations, each its solver role's module or STAGE's
// placeholder until it lands (stage/stations.js); the ball through the whole run; the slow-motion director's tour
// (stage/director.js); the camera's overlay (stage/hud.js); live firing; dust and debris
// (stage/dust.js). Three modes: the tour (the director has the camera and the clock), the lab (a free camera, the clock at
// a chosen time scale, scrubbed either way), and fire (a live run at the chosen target, projectile and speed).
//
// URL options: ?shot (no overlay), ?r=<s> (the tour frozen at that playback time), ?T=<ms> (lab mode frozen at that run
// time), ?cam=x,y,z,tx,ty,tz[,fov], ?floorfade=A0,A1,D0,D1,P (the floor's fade, stage/set.js). window.__shatter: timings
// and state for scripted checks (tools/stage/watch.mjs); __shatter.camAt(r) the tour's lens at page time r.
import * as TSL from 'three/tsl';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createApp, params } from './stage/app.js';
import { buildSet } from './stage/set.js';
import { lab } from './shared/lab.js';
import { loadStations, ballPath } from './stage/stations.js';
import { createTour, cameraRate } from './stage/director.js';
import { createHud } from './stage/hud.js';
import { createDust } from './stage/dust.js';
import { createSmokeDust, dustOf } from './stage/smokedust.js';
import wreckJoints from './solids/wreck-joints.json';
import FIRST_LOAD from './shared/first-load.json';
import { createProbes } from './stage/probes.js';
import { createHaze } from './stage/haze.js';
import { pipelinesOf, cardDone } from './stage/pipelines.js';

// (the line's stations; the set pieces are off it)
const LINE = lab.stations.filter(s => !s.set), first = LINE[0].centre, last = LINE[LINE.length - 1].centre;
// (bloom on the glints only: the threshold is above anything lit but a specular highlight or a lamp's face)
const app = await createApp({ title: 'Shatterlab', exposure: 1.0, bloom: { strength: 0.32, threshold: 4.0, radius: 0.3 }, camera: { fov: 36, pos: [(first[0] + last[0]) / 2 - 2, 2.3, 9.8], target: [(first[0] + last[0]) / 2, 1.0, 0] } });
const { THREE, scene, renderer, camera, controls, state } = app;
Object.assign(state, { renderer, scene });   // (for scripted probes)

// image-based light: a photographed studio (Poly Haven's Monochrome Studio 02: strip soft boxes and an octabox), its white
// walls dimmed so the glass, the steel and the polished floor reflect the lights against black (shared/assets.js), turned
// so its strips stand where the key and the rims are; three.js's RoomEnvironment if the assets are not fetched
app.status('Loading the studio…');
// (the files the lab needs before it opens: remade by tools/stage/first-load.mjs after a bake; ?noahead: each when asked for)
if (!params.has('noahead')) app.ahead(FIRST_LOAD);
// (imported dynamically, as the roles' modules import it: a module of its own in the build. Statically imported it would
// be bundled into this entry, whose top-level awaits are still running when a station's module imports it: that import
// would wait for this module to finish, and this module for the station: the page would never load)
const { materialMaps, studioEnvironment, settled } = await import('./shared/assets.js');
// (PROPS's KTX2 maps: GPU-compressed where encoded, tools/props/ktx2.mjs; ?nobasis: the webp)
const KTX = params.has('nobasis') ? null : await import('./props/ktx2.js'); KTX?.useKtx2(renderer); state.ktx2 = () => KTX?.ktx2Stats() ?? null;
{
  const env = params.has('noenv') ? null : await studioEnvironment(THREE, renderer);   // (the defaults: every role's call shares the one PMREM)
  if (env) { scene.environment = env; scene.environmentIntensity = 0.8; scene.environmentRotation.set(0, -0.9, 0); }
  else { const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.35; }
  state.environment = env ? 'studio (Poly Haven)' : 'RoomEnvironment';
}
// the set's photographed materials (null where not fetched: the set keeps its procedural look)
// (the painted steel's wear is its roughness alone: only that map; the floor and the board use theirs all but height)
const setMaps = Object.fromEntries(await Promise.all([['floor', [5, 5], ['color', 'normal', 'orm']], ['board', [8, 3], ['color', 'normal', 'orm']], ['paint', [1, 1], ['orm']]].map(async ([n, repeat, maps]) => [n, await materialMaps(THREE, n, { repeat, maps })])));
// the reflection probes (stage/probes.js): made before the set, so the set, the props and the stations' modules can ask
// for them (probes.apply(m)); captured once everything is built, before the warm (?noprobes: none). Seven along the line,
// and one in the bottle's bay (its water and shards: the line's nearest is 2.1 m off; ?nobay: none)
const probes = params.has('noprobes') ? null : createProbes(THREE, renderer, scene, { at: [[-8.0, 1.2, 0.2], [-5.5, 1.2, 0.8], [-2.5, 1.2, 1.5], [1.6, 1.3, 0.6], [5.2, 1.3, 0.6], [8.8, 1.3, 0.6], [13.2, 1.4, 1.8]], bays: params.has('nobay') ? [] : [[-2.9, 0.95, 3.6]], size: params.num('probesize', 256) });
const set = buildSet(THREE, scene, lab, { maps: setMaps, floorFade: params.get('floorfade'), cycI: params.num('cyc', 6), shadowRadius: params.num('shadowradius', 2.5), withRoom: !params.has('noroom'), withProps: !params.has('noprops'), withWear: !params.has('nowear'), shadowMin: params.num('shadowmin', 0.04), softWarm: params.num('softwarm', 0.65), rimRatio: params.num('rimratio', 0.6), rimGel: params.has('rimgel') ? parseInt(params.get('rimgel'), 16) : undefined, probes });
state.rims = set.lights.rims.map(r => +r.intensity.toFixed(1));
// (for the tools: what the lens sees at a screen point, local scripts' raycasts)
state.camera = camera; state.THREE = THREE;
// (physically based exposure: metered off the key, set.js; ?ev=<stops> to open or close it)
renderer.toneMappingExposure = set.meter.exposure * 2 ** (+(params.get('ev') ?? 0));
state.meter = { ...set.meter, exposureSet: renderer.toneMappingExposure };
state.setMerged = `${set.merged} meshes into ${set.meshes}`;
// the haze: the spot lights' beams in the air (stage/haze.js; ?nohaze, ?haze=<density per m>)
const haze = params.has('nohaze') ? null : createHaze({ camera, depthNode: app.scenePass.getTextureNode('depth'), spots: set.spots, density: params.num('haze', 0.0035) });
if (haze) app.setHaze(haze.node);
// exposure, shot by shot, as an operator meters it: an incident reading at the shot's target of its key (the brightest of
// the key, the set pieces' spots and the soft box over the line at that point, the meter's dome toward the light), and
// the exposure that puts an 18 % card there at scene-linear 0.18 (pi / E), scaled so the line's middle keeps the
// exposure set.js meters there; held within -1 and +1.3 stops of that, eased over 0.4 s while a shot moves, cut at cuts
const keyLights = [set.lights.key, ...set.lights.setSpots];
const meterKey = p => {
  let best = 0;
  for (const l of keyLights) {
    const d = new THREE.Vector3(...p).sub(l.position), r2 = d.lengthSq(), axis = l.target.position.clone().sub(l.position).normalize();
    const c = d.normalize().dot(axis), cone = THREE.MathUtils.smoothstep(c, Math.cos(l.angle), Math.cos(l.angle * (1 - l.penumbra)));
    best = Math.max(best, l.intensity * cone / r2);
  }
  { const T = set.lights.top, n = new THREE.Vector3(0, 0, 1).applyQuaternion(T.quaternion), d = new THREE.Vector3(...p).sub(T.position), r2 = d.lengthSq(), c = Math.max(0, d.normalize().dot(n));
    best = Math.max(best, T.intensity * T.width * T.height * c / Math.max(r2, 1)); }
  return best;
};
// (measured at 1080p on the face toward the lens: the oak's side at r 50.8 (215,189,163) at the meter's reading, (183,152,122)
// at -1.2, where the vise's black base still holds its edges; the concrete paver (186,185,188) at the meter's, about 1.96,
// and (157,156,158) at -1, its dust grey-white)
const EV_TRIM = { 'wood-end': -1.2, concrete: -1.0 };
const meterMid = meterKey([LINE[Math.floor(LINE.length / 2)].centre[0], 1.0, 0]), evOffset = 2 ** (+(params.get('ev') ?? 0));
const exposureAt = p => { const E = meterKey(p); return set.meter.exposure * Math.min(2 ** 1.3, Math.max(0.5, E > 0 ? meterMid / E : 1)); };
// (and a trim in stops for a shot whose target the incident reading misses: lit as well by its rims, the fill and the
// lab's bounce from the probes, which the key's reading leaves out, a pale target read near white; as an operator
// checks a reflected reading off the target itself and stops down. ?evtrim=<shot>:<stops>,... to set them)
const evTrim = { ...EV_TRIM, ...Object.fromEntries((params.get('evtrim') ?? '').split(',').filter(Boolean).map(x => { const [k, v] = x.split(':'); return [k, +v]; })) };
state.evTrim = evTrim;
let exposureNow = renderer.toneMappingExposure / evOffset;
state.exposureAt = p => +exposureAt(p).toFixed(3);

// ---------------------------------------------------------------- the run
app.status('Loading the Gauntlet…');
const chainR = await fetch('data/gauntlet/chain.json');
if (!chainR.ok) { app.fail('The Gauntlet has not been baked yet: run <code>npm run gauntlet -- --align</code> (README, "Run it").'); throw new Error('no chain'); }
const chain = await chainR.json();
// (the probes, made above: a module calls ctx.probes.apply(m) in its create() and the material takes them at the capture)
const ctx = { THREE, TSL, scene, renderer, camera, lab, probes, status: app.status };
const stations = await loadStations(ctx, chain);
const ballAt = ballPath(lab, chain, stations);
const hitTimes = {};
for (const [id, s] of stations) { const h = s.inst.events?.(0, 99).find(e => e.kind === 'hit'); if (h && s.row?.reached) hitTimes[id] = s.row.tIn + h.t; }
const tour = createTour({ lab, chain, ballAt, hitTimes, solverOf: id => { const s = stations.get(id); return s ? `${s.source === 'placeholder' ? 'Stand-in, as this station\'s recorded run did not load: ' : ''}${s.solver}` : ''; } });

// the ball: polished steel
const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(lab.ball.diameter / 2, 48, 24), new THREE.MeshStandardNodeMaterial({ color: 0xd6d9dd, metalness: 1, roughness: 0.12 }));
ballMesh.castShadow = true; scene.add(ballMesh);

// dust: from the smoke solver where ceramic, brick and concrete break (stage/smokedust.js), and grit for every material
const dusts = new Map(), smokes = new Map();
for (const [id, s] of stations) {
  const material = s.inst.meta?.material ?? s.station.material;
  // (a set piece's grid covers what it breaks: the wreck's whole wall and where it falls, the racking wall, the beam)
  const c = s.station.centre, k = s.station.set?.kind;
  const bounds = k === 'wreck' ? { lo: [c[0] - 1.5, 0, c[2] - 0.9], hi: [c[0] + 1.5, 1.9, c[2] + 2.4], dx: 0.075 } : k === 'racking' ? { lo: [c[0] - 1.0, 0, c[2] - 0.5], hi: [c[0] + 1.0, 1.75, c[2] + 0.8], dx: 0.06 } : k === 'beam' ? { lo: [c[0] - 0.65, 0, c[2] - 0.45], hi: [c[0] + 0.65, 0.95, c[2] + 0.55], dx: 0.04 } : null;
  // (the racking wall is pushed slowly: its dust puffs out of its joints, out of the wall's face, and little of it, 0.5 g in
  // all: mortar sheared slowly crumbles rather than bursts)
  // (the wreck's mortar dust from its joints as they open: tools/solids/wreck-joints.mjs, read from this bake (its events
  // and its hit agree), else from its cracks)
  const events = s.inst.events?.(0, 99) ?? [], hitT = events.find(e => e.kind === 'hit')?.t;
  const joints = k === 'wreck' && wreckJoints.source.events === events.length && Math.abs(wreckJoints.source.tHit - hitT) < 1e-5 ? wreckJoints.joints : null;
  if (k === 'wreck') state.wreckJoints = joints ? joints.length : `not this bake: ${events.length} events, hit at ${hitT}`;
  if (dustOf(material) && !params.has('nosmoke')) smokes.set(id, createSmokeDust(THREE, renderer, scene, { station: s.station, material, events, ballDir: k ? [0, 0, 1] : lab.cannon.aim, stopped: !!s.inst.ballOut?.stopped, exitSpeed: s.inst.ballOut?.v ? Math.hypot(...s.inst.ballOut.v) : null, bounds, kick: k === 'racking' ? 0.3 : null, maxMass: k === 'racking' ? 5e-4 : undefined, joints, pieces: wreckJoints.source.pieces }));
  if (s.inst.dust && !params.has('nogrit')) dusts.set(id, createDust(THREE, scene, { material, emitters: s.inst.dust, floorY: 0, puffs: !dustOf(material) }));
}
state.smokeDust = [...smokes].map(([id, d]) => `${id}: ${d.bursts} bursts, ${+(d.airborneKg * 1000).toPrecision(3)} g, ${d.gritCount} grains (${d.gritByMass} by mass)`);
// (for probes: a station's smoke dust, its optical depths among them)
state.smokeOf = id => smokes.get(id);
state.smokeMs = () => [...smokes].filter(([, d]) => d.ms > 0.05).map(([id, d]) => [id, +d.ms.toFixed(2), +d.sim.time.toFixed(3)]);

// ---------------------------------------------------------------- live firing (Rapier in the page)
let R = null;
app.status('Starting the live solver…');
{ const m = await import('@dimforge/rapier3d-simd-compat'); R = m.default ?? m; await R.init(); }
const live = { on: false, id: null, T: 0, speed: 1 / 100, achieved: 1 / 100, ballD: lab.ball.diameter, inst: null, role: null, ms: 0 };
// a role module's live run: its own instance (create with mode 'live'), stepped by the page; the baked one hidden meanwhile
const roleLive = inst => ({
  live: { get t() { return roleT; }, ball: () => inst.ball(roleT) ?? { p: [0, -1, 0], v: [0, 0, 0] }, firstHit: -1 },
  // (a live run that needs longer than dt says how much of it it took, and the clock goes on by that)
  stepLive(dt) { const t0 = roleT; roleT += inst.step(dt) ?? dt; roleEvents.push(...inst.events(t0, roleT)); return inst.stats?.().subs ?? Math.max(1, Math.round(dt / 2.5e-4)); },
  liveEvents: () => roleEvents.splice(0), stopLive() {},
});
let roleT = 0; const roleEvents = [];
async function fire({ station: id, diameter, speed }) {
  const s = stations.get(id); if (!s) return;
  stopLive();
  const st = s.station, rho = lab.ball.density, mass = rho * Math.PI / 6 * diameter ** 3;
  const ballIn = { t: 0, p: [st.window.entry, st.impact[1], st.impact[2]], v: [speed, 0, 0] };
  const projectile = { kind: 'sphere', diameter, mass, material: 'steel' };
  if (s.source === 'placeholder') { s.inst.startLive(R, ballIn, { diameter, mass }); live.inst = s.inst; }
  else {
    const inst = await s.module.create({ ...ctx, station: st, mode: 'live', dataUrl: s.row?.data ?? `data/${st.role.toLowerCase()}/${st.id}/`, quality: 'live' }, { projectile, ballIn });
    await inst.warm?.(renderer, camera);
    scene.add(inst.group); s.inst.group.visible = false;
    roleT = 0; roleEvents.length = 0; live.role = { inst, s }; live.inst = roleLive(inst);
  }
  Object.assign(live, { on: true, id, T: 0, ballD: diameter, mass, speedIn: speed });
  smokes.get(id)?.live(true);
  ballMesh.scale.setScalar(diameter / lab.ball.diameter);
  dusts.get(id)?.resetLive();
  mode = 'fire'; clock.playing = true;
  // the station's shot, from the camera side
  const sh = st.shot, a = sh.azimuth * Math.PI / 180, e = sh.elevation * Math.PI / 180;
  controls.target.set(...sh.look); camera.position.set(sh.look[0] + Math.sin(a) * Math.cos(e) * sh.distance * 1.1, sh.look[1] + Math.sin(e) * sh.distance, sh.look[2] + Math.cos(a) * Math.cos(e) * sh.distance * 1.1);
  camera.fov = sh.fov; camera.updateProjectionMatrix();
  app.walk.orbit();   // (on a station: a drag orbits it again, as after the tour)
}
function stopLive() {
  if (live.on) smokes.get(live.id)?.live(false);
  if (live.inst) live.inst.stopLive();
  for (const [, s] of stations) s.lastPose = NaN;
  if (live.role) { scene.remove(live.role.inst.group); live.role.inst.dispose?.(); live.role.s.inst.group.visible = true; live.role = null; }
  live.on = false; live.inst = null; ballMesh.scale.setScalar(1);
}

// ---------------------------------------------------------------- clock, modes, overlay
let mode = params.has('T') ? 'lab' : 'tour';
const clock = { r: params.num('r', 0), T: params.num('T', 0) / 1000, speed: 1 / 100, playing: !params.has('r') && !params.has('T') };
const SCALES = [{ label: '1×', speed: 1 }, { label: '1/10', speed: 0.1 }, { label: '1/100', speed: 0.01 }, { label: '1/1000', speed: 0.001 }];
const hud = createHud({
  tour, stations: LINE, names: Object.fromEntries(lab.stations.map(s => [s.id, s.label])), scales: SCALES,
  onScrub: u => { if (mode === 'fire') return; if (mode === 'tour') clock.r = u * tour.duration; else clock.T = u * chain.end; clock.playing = false; },
  onPlay: () => { clock.playing = !clock.playing; },
  onScale: sp => { if (mode === 'fire') { live.speed = sp; return; } if (mode === 'tour') { clock.T = tour.at(clock.r).T; mode = 'lab'; } clock.speed = sp; clock.playing = true; },
  onMode: m => { if (m === 'tour') { stopLive(); hud.closeFire(); mode = 'tour'; clock.playing = true; } else if (m === 'fire') { mode = 'fire'; } },
  onFire: o => fire(o),
});
// taking the camera ends the tour's hold on it (the clock goes on in the lab mode): a drag, or a key that walks (stage/walk.js)
const takeCamera = () => { if (mode === 'tour') { const f = tour.at(clock.r); clock.T = f.T; mode = 'lab'; clock.speed = f.speed > 0 ? Math.max(f.speed, 1e-3) : 0.01; } };
renderer.domElement.addEventListener('pointerdown', takeCamera);
app.walk.bind({ take: takeCamera, free: () => mode !== 'tour', floor: set.floorOpen });
// pick a target to fire at
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
renderer.domElement.addEventListener('click', e => {
  if (mode !== 'fire') return;
  ndc.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); ray.setFromCamera(ndc, camera);
  let best = null;
  for (const st of LINE) {
    const b = new THREE.Box3(new THREE.Vector3(...st.target.min.map((x, k) => x + st.centre[k])), new THREE.Vector3(...st.target.max.map((x, k) => x + st.centre[k])));
    const hit = ray.ray.intersectBox(b, new THREE.Vector3());
    if (hit && (!best || hit.distanceTo(camera.position) < best.d)) best = { id: st.id, d: hit.distanceTo(camera.position) };
  }
  if (best) hud.selectTarget(best.id);
});
addEventListener('keydown', e => { if (e.code === 'Space') { clock.playing = !clock.playing; e.preventDefault(); } });

// ?hide=<name>,...: leave named parts out from the start (for finding what costs or shows what; never at run time)
if (params.get('hide')) { const off = params.get('hide').split(','); scene.traverse(o => { if (off.includes(o.name)) o.visible = false; }); }

// ---------------------------------------------------------------- warm everything under the loading bar
// a station is posed only while it is in view (its target and a metre round it, where its pieces fly): posing is
// a pure function of its time, so one coming into view is posed then; out of view it costs nothing
const frustum = new THREE.Frustum(), projView = new THREE.Matrix4();
// (what a station's pieces can reach: a line station's target and what flies off it down the line; a set piece's own
// extent, the wreck's with its rubble 2.5 m in front)
const setReach = { press: [[-0.4, -0.9, -0.4], [0.4, 1.6, 0.4]], racking: [[-1.0, 0, -0.6], [1.0, 1.9, 0.6]], beam: [[-0.8, -0.42, -0.5], [0.8, 2.1, 0.5]], tear: [[-0.3, -0.45, -0.35], [0.7, 0.45, 0.35]], bottle: [[-0.9, -0.75, -0.9], [0.9, 1.0, 0.9]], wreck: [[-1.6, 0, -1.2], [1.6, 5.0, 3.2]] };
const viewBox = new Map([...stations].map(([id, s]) => {
  const c = s.station.centre, T = s.station.target, k = s.station.set?.kind, R = setReach[k];
  if (R) return [id, new THREE.Box3(new THREE.Vector3(c[0] + R[0][0], Math.max(0, c[1] + R[0][1]), c[2] + R[0][2]), new THREE.Vector3(c[0] + R[1][0], c[1] + R[1][1], c[2] + R[1][2]))];
  return [id, new THREE.Box3(new THREE.Vector3(c[0] + T.min[0] - 0.6, 0, -1.2), new THREE.Vector3(c[0] + T.max[0] + 1.2, c[1] + T.max[1] + 0.8, 1.2))];
}));
let viewAll = false;
// (state.poseLog: every pose over 3 ms, [frame, id, ms, why], the last 200, for finding what costs a frame)
const poseLog = (state.poseLog = []);
let frameNo = 0;
const poseOne = (id, s, tl, tc, why) => {
  const t0 = performance.now();
  s.inst.pose(tl); s.lastPose = tc;
  const mv = set.moving.get(id), pr = s.inst.press; if (mv && pr?.platenY) mv.put(pr.platenY(Math.max(0, Math.min(tl, s.inst.duration ?? tl))));
  const ms = performance.now() - t0; if (ms > 3) { poseLog.push([frameNo, id, +ms.toFixed(1), why]); if (poseLog.length > 200) poseLog.shift(); }
};
// shadows only from stations in view or near it: the key's shadow map is drawn every frame, and every mesh in its cone
// is one more draw in it (BONDS's walls draw each piece on its own: the wreck's 600 and the wall's 176 cost about 800
// draws a frame in every shot, seen or not). A station casts while its box grown by SHADOW_REACH is in view (the key's
// shadows fall away from it, down the line and back; a caster just out of frame can still throw one into it) and within
// SHADOW_FAR of the camera (chosen: past 10 m a target's own shadow is a few pixels of a wide shot, and the wide shots see
// every station at once). Meshes' castShadow only, never a light's.
const SHADOW_REACH = 1.5, SHADOW_FAR = 10;
const nearCam = box => box.distanceToPoint(camera.position) < SHADOW_FAR;
const shadowBox = new Map([...viewBox].map(([id, b]) => [id, b.clone().expandByScalar(SHADOW_REACH)]));
const castShadows = (s, on) => {
  if (s.shadowOn === on) return;
  s.shadowOn = on;
  s.inst.group.traverse(o => { if (!o.isMesh) return; if (o.userData.casts === undefined) o.userData.casts = o.castShadow; o.castShadow = on && o.userData.casts; });
};
const timeOf = (s, T) => { const tl = s.row?.reached ? T - s.row.tIn : -1; return [tl, Math.min(Math.max(tl, -1e-3), s.inst.duration ?? 1e9)]; };
const poseAll = T => {
  frameNo++;
  camera.updateMatrixWorld(); projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(projView);
  let cold = 0;
  for (const [id, s] of stations) {
    const [tl, tc] = timeOf(s, T);
    castShadows(s, viewAll || (live.on && live.id === id) || (frustum.intersectsBox(shadowBox.get(id)) && nearCam(shadowBox.get(id))));
    if (live.on && live.id === id) continue;
    // (the line's stations are posed whether their box is in view or not: their pieces fly metres down the line and lie
    // on the floor far from it, and a station left unposed while its pieces are in view shows them frozen, then jumping
    // when it comes back; their poses are cheap. Only the set pieces, in bays of their own, wait until they are in view,
    // and the first of those coming into view are posed one a frame, unless posed ahead for the next shot)
    // (a set piece out of view is hidden as well: nothing of it is drawn, and a screen-space surface of its, the bottle's
    // water, drawn from targets made for another view, does not show where it is not)
    if (s.station.set && !viewAll && !frustum.intersectsBox(viewBox.get(id))) { if (!s.ahead) s.lastPose = NaN; if (s.inst.group.visible) s.inst.group.visible = false; continue; }
    s.ahead = false;
    // (one waiting for its first pose stays hidden: never drawn as it was posed for another time)
    if (s.station.set && !viewAll && Number.isNaN(s.lastPose)) { if (cold++ > 0) continue; }
    if (!s.inst.group.visible) s.inst.group.visible = true;
    // (a station is posed again only when the time it shows has changed: held frames and finished runs cost nothing; one
    // that draws in screen space (inst.alwaysPose; the bottle's water, which GLASS's module updates in pose) every frame)
    if (tc !== s.lastPose || (s.inst.alwaysPose ?? id === 'bottle')) poseOne(id, s, tl, tc, 'view');
    dusts.get(id)?.time(tl);
    smokes.get(id)?.setTime(tl);
  }
  if (!live.on) { const b = ballAt(T); if (b) ballMesh.position.set(...b.p); }
};
// posing ahead: over the last frames of a tour shot, the next shot's stations that are out of view now are posed, one a
// frame, at the time the next shot opens on, so a cut does not bring their first poses all into its first frame (they
// are out of view: posing them early shows nothing wrong)
const AHEAD = 0.25;   // s of the tour before a cut (chosen: 15 frames, enough for the most stations a shot opens on)
const aheadCam = new THREE.PerspectiveCamera(), aheadFr = new THREE.Frustum(), aheadPV = new THREE.Matrix4();
let aheadFor = -1, aheadT = 0;
const poseAhead = (r, k) => {
  const sh = tour.shots[k], nx = tour.shots[k + 1];
  if (!nx || sh.end - r > AHEAD || live.on) return;
  if (aheadFor !== k + 1) {
    const g = tour.at(nx.start + 1e-4);
    aheadCam.aspect = camera.aspect; aheadCam.near = camera.near; aheadCam.far = camera.far; aheadCam.fov = g.fov;
    aheadCam.position.set(...g.eye); aheadCam.lookAt(...g.look); aheadCam.updateProjectionMatrix(); aheadCam.updateMatrixWorld();
    aheadPV.multiplyMatrices(aheadCam.projectionMatrix, aheadCam.matrixWorldInverse); aheadFr.setFromProjectionMatrix(aheadPV);
    aheadFor = k + 1; aheadT = g.T;
  }
  for (const [id, s] of stations) {
    const box = viewBox.get(id);
    if (!s.station.set || frustum.intersectsBox(box) || !aheadFr.intersectsBox(box)) continue;   // (the line's are posed every frame)
    const [tl, tc] = timeOf(s, aheadT);
    if (s.ahead && tc === s.lastPose) continue;
    poseOne(id, s, tl, tc, 'ahead'); s.ahead = true;
    return;
  }
};
{
  const t0 = performance.now();
  // (every station's photographed maps in place first: see shared/assets.js settled)
  app.status('Preparing the materials…');
  await settled();
  // the probes: the set and every station at rest, without the ball and the dust; then the set's own lit materials (and
  // the ball) take them: the lab's light reflected and bounced in place of the photographed studio's
  if (probes) {
    app.status('Lighting the lab…');
    for (const [, s] of stations) { s.inst.pose(-1e-3); s.lastPose = NaN; s.inst.group.visible = true; }
    const tc0 = performance.now();
    await probes.capture({ hide: [ballMesh, ...[...smokes.values()].map(d => d.mesh)] });
    state.probeMs = Math.round(performance.now() - tc0);
    probes.apply(ballMesh.material);
    // (?probemode=field: the set's materials blend the probes along the line; one: each takes the probe at the line's
    // middle; ball: only the ball takes them; to measure what each costs)
    const pm = params.get('probemode') ?? 'field', mid = LINE[Math.floor(LINE.length / 2)].centre;
    if (pm !== 'ball') for (const m of set.materials) if (m.isMeshStandardNodeMaterial && !m.isMeshBasicNodeMaterial && (!m.transparent || m.userData.probes)) probes.apply(m, pm === 'one' ? { at: [mid[0], 1.3, 0.6] } : {});
    state.probes = probes.at;
  }
  app.status('Warming the materials…');
  for (const [, d] of smokes) d.warm();
  // (the lens as the page opened it, ?cam= included, put back after the warm-up's frames move it)
  const lens0 = [camera.position.clone(), controls.target.clone(), camera.fov];
  await pipelinesOf(renderer, async () => { await renderer.compileAsync(scene, camera); for (const [, s] of stations) await s.inst.warm?.(renderer, camera); });
  // a frame from every shot of the tour (shadows, post, every pipeline the tour will use), behind the loading screen.
  // (each a frame of its own: the scene pass draws once a frame, and before the page's loop runs nothing moves the frame
  // on, so every render after the first showed the first one's picture again and made no pipelines: frame() moves it on)
  app.status('Rehearsing the tour…');
  const frame = () => { renderer._nodes.nodeFrame.update(); app.post.render(); };
  // (all of it twice: once for the pipelines, made side by side, then drawn: stage/pipelines.js)
  const rehearse = () => {
  viewAll = true;
  for (const sh of tour.shots) { const f = tour.at((sh.start + sh.end) / 2); poseAll(f.T); camera.position.set(...f.eye); camera.lookAt(...f.look); camera.fov = f.fov; camera.updateProjectionMatrix(); frame(); }
  // and every station at each phase of its run (before the blow, through it, its hand-off to rigid bodies, its end),
  // drawn through the page's own passes from the closing wide view that sees the whole lab: what a station shows only
  // at some times (fragments after a hand-off, a burst's pieces) has its pipelines made here, for the scene pass's
  // targets (colour and the normals the ambient occlusion reads): a module's own compileAsync makes them for the
  // canvas's, and the first frame that showed such a part would wait while the GPU made them (100-430 ms)
  {
    const endShot = tour.shots.find(x => x.name === 'end'), g = tour.at(endShot ? endShot.end - 1e-3 : 0);
    camera.position.set(...g.eye); camera.lookAt(...g.look); camera.fov = g.fov + 20; camera.updateProjectionMatrix();
    // (and past its end, as the tour poses a station after its run. The smoke dust's volumes are shown for these frames
    // too: hidden until a station's first burst, they made their pipelines in the tour, two each, front and back)
    for (const [, d] of smokes) d.mesh.visible = true;
    for (const ph of [-1e-3, 0.002, 0.006, 0.015, 0.04, 0.1, 0.3, 0.8, 'end', 'after']) {
      for (const [id, s] of stations) { const D = s.inst.duration, tl = ph === 'after' ? (D ?? 0) + 1 : ph === 'end' ? (D ?? 1e9) : Math.min(ph, D ?? ph); s.inst.pose(tl); s.lastPose = NaN; }
      frame();
    }
    for (const [, d] of smokes) d.mesh.visible = false;
  }
  viewAll = false;
  };
  state.pipelines = await pipelinesOf(renderer, rehearse);
  rehearse();
  camera.position.copy(lens0[0]); controls.target.copy(lens0[1]); camera.fov = lens0[2]; camera.lookAt(lens0[1]); camera.updateProjectionMatrix();
  // (the lab opens when the card has drawn all that, not when it was asked to: else the first frame shown stood for seconds)
  await cardDone(renderer);
  state.warmMs = Math.round(performance.now() - t0);
}
Object.assign(state, { stations: stations.size, placeholders: [...stations.values()].filter(s => s.source === 'placeholder').length, tourSeconds: +tour.duration.toFixed(2), runEnd: chain.end, stopped: chain.stopped });
app.status('Ready');
app.finish();

// ---------------------------------------------------------------- the frame
let poseMs = 0;
app.start(({ dt }) => {
  let T, speed, caption, shot, liveNow = false;
  const tA = performance.now();
  if (mode === 'tour') {
    if (clock.playing && state.ready) clock.r += dt;   // (not while the loading screen still asks something)
    if (clock.r > tour.duration) clock.r = 0;
    const f = tour.at(clock.r);
    if (clock.playing) poseAhead(clock.r, f.shot);
    state.camMs = performance.now() - tA;
    T = f.T; speed = f.speed; caption = f.caption; shot = f.name;
    const gs = f.station ? stations.get(f.station) : null, pr = gs?.inst.press, pz = gs?.inst.pressure;
    if (pz?.peak && gs.row) {
      // (a burst test, the bottle's: the pressure the head's transducer reads against time from the pump's start, the
      // whole ramp drawn though the shot opens near its top; the graph runs 8 % past the burst, so the drop shows)
      const tl = Math.max(0, Math.min(T - gs.row.tIn, gs.inst.duration ?? 1e9)), span = (pz.t1 - pz.t0) * 1.08, now = Math.min(tl, pz.t0 + span), curve = [];
      if (now > pz.t0) {
        const up = Math.min(now, pz.t1), n = 48;
        for (let k = 0; k <= n; k++) { const t = pz.t0 + (up - pz.t0) * k / n; curve.push([t - pz.t0, pz.at(t)]); }
        if (now > pz.t1) { for (let k = 1; k <= 12; k++) { const t = pz.t1 + Math.min(now - pz.t1, 0.002) * k / 12; curve.push([t - pz.t0, pz.at(t)]); } curve.push([now - pz.t0, pz.at(now)]); }
      }
      hud.gauge({ kind: 'pressure', title: 'PRESSURE', p: pz.at(tl), t: tl - pz.t0, max: pz.max, span, peak: { p: pz.peak.p, t: pz.peak.t - pz.t0 }, curve });
    } else if (pr?.force && pr?.travel && gs.row) {
      const tl = Math.max(0, Math.min(T - gs.row.tIn, gs.inst.duration ?? 1e9)), n = 48, curve = [];
      for (let k = 0; k <= n; k++) { const tk = tl * k / n; curve.push([pr.travel(tk), pr.force(tk)]); }
      const total = pr.travel(gs.inst.duration ?? tl) || pr.travel(tl) || 0.01;
      hud.gauge({ title: pr.horizontal ? 'RAM' : 'PRESS', force: pr.force(tl), travel: pr.travel(tl), maxForce: (pr.maxForce ?? pr.peak?.force ?? 1) * 1.1, peak: pr.peak, totalTravel: total, curve });
    } else hud.gauge(null);
    camera.position.set(...f.eye); controls.target.set(...f.look); camera.lookAt(...f.look);
    if (camera.fov !== f.fov) { camera.fov = f.fov; camera.updateProjectionMatrix(); }
    app.lens.focus.value = Math.hypot(f.eye[0] - f.look[0], f.eye[1] - f.look[1], f.eye[2] - f.look[2]); app.lens.range.value = f.lens.range; app.lens.bokeh.value = params.has('nodof') ? 0 : f.lens.bokeh;
    // (bullet time is one exposure for the whole orbit, as a bullet-time rig's cameras all share theirs: the line's; metered
    // on the ball it opened 1.3 stops at the cannon's dark end and the floor there went pale grey)
    const want = (f.kind === 'bullet' ? set.meter.exposure : exposureAt(f.look)) * 2 ** (evTrim[f.name] ?? 0);
    exposureNow = f.cut || !clock.playing ? want : exposureNow + (want - exposureNow) * (1 - Math.exp(-dt / 0.4));
    renderer.toneMappingExposure = exposureNow * evOffset; state.exposure = +exposureNow.toFixed(3);
  } else if (mode === 'fire' && live.on) {
    hud.gauge(null);
    liveNow = true;
    const want = clock.playing ? dt * live.speed : 0, t0 = performance.now(), tBefore = live.inst.live.t;
    const n = want > 0 ? live.inst.stepLive(want, 160) : 0;
    live.T = live.inst.live.t; live.ms = performance.now() - t0;
    live.achieved = dt > 0 && want > 0 ? (live.T - tBefore) / dt : live.speed;
    T = live.T; speed = clock.playing ? Math.max(live.achieved, 1e-5) : 0;
    const b = live.inst.live.ball(); ballMesh.position.set(...b.p);
    const st = stations.get(live.id), evs = live.inst.liveEvents();
    const em = evs.filter(e => e.kind === 'break').map(e => [e.p[0], e.p[1], e.p[2], e.t, b.v[0] * 0.4, 0.6, 0, e.size ?? 0.01]);
    if (em.length) dusts.get(live.id)?.addLive(em);
    const sd = smokes.get(live.id); if (sd) { for (const e of evs) sd.burst(e, live.T); sd.stepLive(live.T); }
    dusts.get(live.id)?.time(live.T);
    caption = { kicker: `live · ${(live.ballD * 1000).toFixed(0)} mm ball, ${live.mass.toFixed(2)} kg at ${live.speedIn} m/s`, title: st.station.label, line: `${st.solver} · ${live.ms.toFixed(1)} ms a frame, ${n} steps` };
    shot = 'live';
  } else {
    hud.gauge(null);
    if (clock.playing) clock.T += dt * clock.speed;
    if (clock.T > chain.end) clock.T = 0;
    T = clock.T; speed = clock.playing ? clock.speed : 0;
    const near = [...stations.values()].filter(s => s.row?.reached && T >= s.row.tIn - 0.01).pop();
    caption = near ? { kicker: 'lab', title: near.station.label, line: near.solver } : { kicker: 'lab', title: 'Shatterlab', line: 'drag to look, WASD to move; the time scale and the bar move the run' };
    shot = 'lab';
  }
  // (the free camera's lens: focused on what is at the view's centre (stage/walk.js), its depth of field growing with the
  // square of that distance as a lens's does: 1.2 m at 2.5 m, the close look about a station as before; the lab's far
  // end sharp when walked away from it)
  if (mode !== 'tour') { const fd = app.walk.focus(dt) ?? camera.position.distanceTo(controls.target); app.lens.focus.value = fd; app.lens.range.value = Math.max(1.2, 0.19 * fd * fd); app.lens.bokeh.value = params.has('nodof') ? 0 : 0.8; }
  if (!liveNow) {
    const t0 = performance.now();
    poseAll(T);
    poseMs = performance.now() - t0;
  }
  const rate = cameraRate(speed);
  hud.set({ speed, T, rate, shot, caption, live: liveNow, playing: clock.playing, mode, scaleOn: mode === 'fire' ? live.speed : clock.speed, progress: mode === 'tour' ? clock.r / tour.duration : mode === 'fire' ? 0 : T / chain.end });
  Object.assign(state, { mode, r: clock.r, T, speed, fpsCamera: rate.fps, poseMs, liveMs: live.ms ?? 0, shot });
});
state.seekTour = r => { mode = 'tour'; clock.r = r; clock.playing = false; };
state.playTour = () => { mode = 'tour'; clock.playing = true; };
state.fire = o => fire(o);
state.setLiveSpeed = sp => { live.speed = sp; };
// (for the checks: a live shot put away and the lab at rest seen from where it was watched; how the live run is doing)
state.rest = () => { stopLive(); hud.closeFire(); mode = 'lab'; clock.T = 0; clock.playing = false; };
state.liveNow = () => ({ on: live.on, id: live.id, T: live.T, rate: live.achieved, ...(live.role?.inst.stats?.() ?? {}) });
state.tour = tour.shots;
state.hits = hitTimes;
state.realAt = (name, T) => tour.realAt(name, T);
state.camAt = r => { const f = tour.at(r); return { eye: f.eye, look: f.look, fov: f.fov, shot: f.name }; };
// __shatter.ballJumps(fps = 60): the tour walked at its playback frames, the ball's move between each two frames of one
// shot against what its speed allows (a ball read at a bake's nearest frame holds still, then hops): every frame that
// moved further, the worst first, as { r, shot, T, movedMm, allowedMm }
state.ballJumps = (fps = 60) => {
  const out = []; let prev = null;
  for (let n = 0, r = 0; r <= tour.duration; r = ++n / fps) {
    const f = tour.at(r), b = ballAt(f.T);
    if (prev && b && prev.shot === f.name && f.T >= prev.T) {
      const moved = Math.hypot(b.p[0] - prev.p[0], b.p[1] - prev.p[1], b.p[2] - prev.p[2]);
      const allowed = Math.max(Math.hypot(...b.v), Math.hypot(...prev.v)) * (f.T - prev.T) * 1.5 + 5e-4;
      if (moved > allowed) out.push({ r: +r.toFixed(3), shot: f.name, T: +f.T.toFixed(5), movedMm: +(moved * 1000).toFixed(1), allowedMm: +(allowed * 1000).toFixed(2) });
    }
    prev = b ? { p: b.p, v: b.v, T: f.T, shot: f.name } : null;
  }
  return out.sort((x, y) => y.movedMm - x.movedMm);
};
