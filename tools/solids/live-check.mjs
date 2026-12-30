// SOLIDS: the live mode run headless as the page runs it (web/src/solids/live.js): its cost per frame (ms of solver work for
// each frame's step at the page's slow-motion rate) and a strip of it.
//   node --import ./tools/register.mjs tools/solids/live-check.mjs --station concrete [--slow 0.002] [--frames 240]
import { writeFileSync } from 'node:fs';
import * as TSL from 'three/tsl';
import { getGpu, closeGpu, encodePNG } from 'daedala';
import { lab, stationById } from '../../web/src/shared/lab.js';
import { createLive } from '../../web/src/solids/live.js';
import { args, ballInFor } from './lib.mjs';

const A = args(), st = stationById(A.station), { THREE, renderer, device } = await getGpu();
const scene = new THREE.Scene(); scene.background = new THREE.Color(0.12, 0.125, 0.135);
scene.add(new THREE.HemisphereLight(0xdfe6ee, 0x30302c, 0.9));
const key = new THREE.DirectionalLight(0xfff4e6, 3.2); key.position.set(st.centre[0] - 1.5, st.centre[1] + 2.5, st.centre[2] + 2.2); key.target.position.set(...st.centre); scene.add(key, key.target);
const C = st.centre, size = Math.max(...st.target.size), W = 400, H = 320;
const cam = new THREE.PerspectiveCamera(30, W / H, 0.01, 60), az = 0.6, dist = 1.1 * size + 0.15;
cam.position.set(C[0] - Math.sin(az) * dist, C[1] + 0.2 * dist, C[2] + Math.cos(az) * dist); cam.lookAt(...C);
const ctx = { THREE, TSL, scene, renderer, camera: cam, station: st, lab, mode: 'live', dataUrl: '', quality: 'live' };
const inst = createLive(ctx, { projectile: { diameter: lab.ball.diameter, mass: lab.ball.mass }, ballIn: ballInFor(st) }, st.id);
scene.add(inst.group);
const ballM = new THREE.Mesh(new THREE.SphereGeometry(lab.ball.diameter / 2, 32, 16), new THREE.MeshStandardNodeMaterial({ color: 0xd8dadf, roughness: 0.15, metalness: 1 })); scene.add(ballM);
await inst.warm(renderer, cam);
const slow = +(A.slow ?? 0.002), dtFrame = slow / 60, frames = +(A.frames ?? 300);
const costs = [], shots = [], out = new Uint8Array(W * 6 * H * 4), rt = new THREE.RenderTarget(W, H, { samples: 4, colorSpace: THREE.SRGBColorSpace });
let t = 0, tHit = null; const byPhase = {};
for (let k = 0; k < frames; k++) {
  // (the free flight first, at full speed: the page only slows the clock near the target)
  const dt = tHit === null ? 1 / 600 : dtFrame;
  const t0 = performance.now(), took = inst.step(dt); await device.queue.onSubmittedWorkDone(); const ms = performance.now() - t0;
  t += took;
  if (tHit === null && inst.events(0, t + 1).some(e => e.kind === 'hit')) tHit = t;
  if (tHit !== null) { const st = inst.stats(); costs.push(ms); (byPhase[st.cut && typeof Worker === 'undefined' ? 'cut' : st.phase] ??= []).push(ms); }
  const pick = tHit !== null && [0, 30, 60, 120, 200, frames - 1].includes(costs.length - 1);
  if (pick || k === frames - 1) {
    const b = inst.ball(t); if (b) ballM.position.set(...b.p);
    renderer.setRenderTarget(rt); renderer.render(scene, cam);
    const px = await renderer.readRenderTargetPixelsAsync(rt, 0, 0, W, H), j = shots.length; shots.push(t);
    if (j < 6) for (let y = 0; y < H; y++) out.set(px.subarray(y * W * 4, (y + 1) * W * 4), (y * W * 6 + j * W) * 4);
  }
}
renderer.setRenderTarget(null);
const s = [...costs].sort((a, b) => a - b), q = p => s[Math.min(s.length - 1, Math.floor(p * s.length))];
const st2 = inst.stats();
const file = A.out ?? `${ROOT}out/live-${st.id}.png`;
writeFileSync(file, encodePNG(out, W * 6, H));
const sum = a => { if (!a?.length) return null; const z = [...a].sort((x, y) => x - y); return { n: z.length, median: +z[z.length >> 1].toFixed(2), p95: +z[Math.min(z.length - 1, Math.floor(0.95 * z.length))].toFixed(2), max: +z[z.length - 1].toFixed(2) }; };
const phases = Object.fromEntries(Object.entries(byPhase).map(([k, v]) => [k, sum(v)]));
console.log(JSON.stringify({ station: st.id, phases, particles: st2.particles, pieces: st2.pieces, simMs: +((t - (tHit ?? t)) * 1000).toFixed(2), frames: costs.length, simPerFrameUs: +(dtFrame * 1e6).toFixed(1), msMedian: +q(0.5).toFixed(2), ms95: +q(0.95).toFixed(2), msMax: +s[s.length - 1].toFixed(2), file }));
inst.dispose(); await closeGpu();
