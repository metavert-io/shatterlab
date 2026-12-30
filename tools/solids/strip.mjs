// SOLIDS: compare strips of a baked station, rendered headless (Daedala's WebGPU in Node) as the page plays it: frames 1/60 s
// apart at a slow-motion rate (--slow, sim seconds per real second), before, during and after the impact, and a close-up.
//   node --import ./tools/register.mjs tools/solids/strip.mjs --station concrete [--slow 0.002] [--from -0.0002] [--n 8]
//     [--close] [--out out/solids-concrete.png] [--times a,b,c]
import { readFileSync, writeFileSync } from 'node:fs';
import { getGpu, closeGpu, encodePNG } from 'daedala';
import { ROOT } from '../daedala-dir.mjs';
import { stationById } from '../../web/src/shared/lab.js';
import { loadBaked, createBaked } from '../../web/src/solids/baked.js';
import { args } from './lib.mjs';

const A = args(), st = stationById(A.station), base = ROOT + `web/public/data/solids/${st.id}/`;
const { THREE, renderer } = await getGpu();
const d = await loadBaked(async f => { const b = readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }, base);
const tgt = createBaked(THREE, d);
const m = d.meta, C = st.centre;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0.12, 0.125, 0.135);
scene.add(new THREE.HemisphereLight(0xdfe6ee, 0x30302c, 0.9));
const key = new THREE.DirectionalLight(0xfff4e6, 3.2); key.position.set(C[0] - 1.5, C[1] + 2.5, C[2] + 2.2); key.target.position.set(...C); scene.add(key, key.target);
const rim = new THREE.DirectionalLight(0xbfd4ff, 1.4); rim.position.set(C[0] + 2, C[1] + 1, C[2] - 2); rim.target.position.set(...C); scene.add(rim, rim.target);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.MeshStandardNodeMaterial({ color: 0x55585c, roughness: 0.6 }));
floor.rotation.x = -Math.PI / 2; scene.add(floor);
// the stand: a table top or the clamps, plain grey
const greyM = new THREE.MeshStandardNodeMaterial({ color: 0x3a3d42, roughness: 0.5, metalness: 0.6 });
if (st.stand.kind === 'table') { const s = st.stand.size ?? [0.3, 0.3], top = new THREE.Mesh(new THREE.BoxGeometry(s[0], 0.03, s[1]), greyM); top.position.set(C[0], st.stand.top - 0.015, C[2]); scene.add(top); const leg = new THREE.Mesh(new THREE.BoxGeometry(0.04, st.stand.top - 0.03, 0.04), greyM); leg.position.set(C[0], (st.stand.top - 0.03) / 2, C[2]); scene.add(leg); }
for (const cl of st.stand.clamps ?? []) { const b = new THREE.Mesh(new THREE.BoxGeometry(...cl.size), greyM); b.position.set(...cl.centre); scene.add(b); }
const ballM = new THREE.Mesh(new THREE.SphereGeometry(0.025, 48, 24), new THREE.MeshStandardNodeMaterial({ color: 0xd8dadf, roughness: 0.12, metalness: 1 }));
scene.add(ballM, tgt.group);
// the camera: three-quarters from the camera side (+z) and a little in front, the target filling the frame
const size = Math.max(...st.target.size), close = !!A.close;
const dist = (close ? 0.9 : 2.6) * size + 0.12, az = (A.az !== undefined ? +A.az : (close ? 38 : 30)) * Math.PI / 180, el = (A.el !== undefined ? +A.el : 14) * Math.PI / 180;
const look = A.look ? A.look.split(',').map(Number) : [C[0] + (close ? 0.01 : 0.03), C[1], C[2]];
const W = +(A.w ?? 560), H = +(A.h ?? 400);
const cam = new THREE.PerspectiveCamera(close ? 30 : 34, W / H, 0.01, 60);
cam.position.set(look[0] - Math.sin(az) * dist * Math.cos(el) * (A.behind ? -1 : 1), look[1] + Math.sin(el) * dist, look[2] + Math.cos(az) * dist * Math.cos(el)); cam.lookAt(...look);
const slow = +(A.slow ?? 0.002), n = +(A.n ?? 8), from = +(A.from ?? -0.0002);
const times = A.times ? A.times.split(',').map(Number) : Array.from({ length: n }, (_, k) => m.tContact + from + k * slow / 60);
const cols = +(A.cols ?? Math.min(times.length, 4)), rows = Math.ceil(times.length / cols);
const out = new Uint8Array(W * cols * H * rows * 4);
const rt = new THREE.RenderTarget(W, H, { samples: 4, colorSpace: THREE.SRGBColorSpace });
await renderer.compileAsync(scene, cam);
for (let k = 0; k < times.length; k++) {
  tgt.pose(times[k]); const b = tgt.ball(times[k]); ballM.position.set(...b.p);
  renderer.setRenderTarget(rt); renderer.render(scene, cam);
  const px = await renderer.readRenderTargetPixelsAsync(rt, 0, 0, W, H);
  const ox = (k % cols) * W, oy = Math.floor(k / cols) * H;
  for (let y = 0; y < H; y++) out.set(px.subarray(y * W * 4, (y + 1) * W * 4), ((oy + y) * W * cols + ox) * 4);
}
renderer.setRenderTarget(null);
const file = A.out ?? `${ROOT}out/solids-${st.id}${close ? '-close' : ''}.png`;
writeFileSync(file, encodePNG(out, W * cols, H * rows));
console.log(`${file}: ${times.length} frames at ${times.map(t => ((t - m.tContact) * 1e3).toFixed(3) + 'ms').join(' ')} (from contact), pose ${tgt.stats().ms.toFixed(1)} ms`);
await closeGpu();
