// SOLIDS: a wood stick in a three-point bend (the Bench's test, ASTM D143's arrangement scaled down): 40 x 2 x 2 cm on
// supports 34 cm apart, a 30 mm nose pressing its middle at 0.3 m/s. Reports the modulus of rupture against the Wood
// Handbook's and how it broke (greenstick: one piece, part-broken; brash: in two), and renders a strip of it bending.
//   node --import ./tools/register.mjs tools/solids/bend.mjs [--species pine|oak] [--out file.png]
import { writeFileSync } from 'node:fs';
import { getGpu, closeGpu, encodePNG } from 'daedala';
import { createSolidMPM, fillSolid, weibullField, grainField, ROW } from 'daedala/solvers/mpm-solid';
import { SOLIDS } from 'daedala/solvers/mpm-solid-materials';
import { fragments, skinVertices, vertexNormals } from 'daedala/solvers/mpm-fragments';
import { fragmentGeometry, fragmentMaterial } from 'daedala/nodes/fragments';
import { args } from './lib.mjs';

const A = args(), species = A.species ?? 'pine', MOR_HB = { pine: 59e6, oak: 105e6 }[species];
const { THREE, renderer } = await getGpu();
// (ASTM D143's static bending: a loading block of 76 mm radius; supports here 30 mm)
const dx = 0.0025, sp = dx / 2, L = 0.4, H = 0.02, r = 0.03, rN = +(A.nose ?? 0.076), R4 = ROW * 4;
const f = fillSolid({ min: [-L / 2, 0.03, -H / 2], max: [L / 2, 0.03 + H, H / 2], spacing: sp, inside: () => true, jitter: 0.2 });
const gf = grainField(f.pos, { axis: [1, 0, 0] }), n = f.mat.length;
const min = [-L / 2 - 4 * dx, -4 * dx, -H / 2 - 4 * dx], max = [L / 2 + 4 * dx, 0.08, H / 2 + 4 * dx], grid = min.map((m, c) => Math.ceil((max[c] - m) / dx) + 1);
const s = createSolidMPM(renderer, { particles: n, grid, dx, origin: min, materials: [species] });
s.setParticles({ pos: f.pos, mat: f.mat, grain: gf.grain, strength: weibullField(f.pos, SOLIDS[species].weibull, SOLIDS[species].grain, 5) });
const nose = { kind: 'capsule', p0: [0, 0.05 + rN, -0.05], p1: [0, 0.05 + rN, 0.05], radius: rN, velocity: [0, -0.3, 0], friction: 0.3 };
s.setColliders([{ kind: 'capsule', p0: [-0.17, 0.03 - r, -0.05], p1: [-0.17, 0.03 - r, 0.05], radius: r, friction: 0.3 }, { kind: 'capsule', p0: [0.17, 0.03 - r, -0.05], p1: [0.17, 0.03 - r, 0.05], radius: r, friction: 0.3 }, nose]);
const per = Math.ceil(2e-3 / s.dtMax(0.3)), snaps = [], keep = new Set([5, 10, 12, 15, 25, 40]);
let prev = 0, peak = 0; const t0 = performance.now();
for (let k = 1; k <= 40; k++) {
  s.step(2e-3, per);
  const c = await s.readColliders(), J = c[2].impulse[1], Fk = Math.abs(J - prev) / 2e-3; peak = Math.max(peak, Fk); prev = J;
  if (A.trace) {
    const b = await s.read(); const cnt = { supM: 0, midBotM: 0, midTopM: 0, midBotF: 0, midTopF: 0, otherM: 0 }; let kM = 0, kF = 0;
    for (let i = 0; i < n; i++) { const o = i * R4, x = f.pos[i * 3], y = f.pos[i * 3 + 1] - 0.04, dm = b[o + 7] > 0.5, df = b[o + 38] > 0.5; kM = Math.max(kM, b[o + 11]); kF = Math.max(kF, b[o + 39]);
      if (Math.abs(x) > 0.14) { if (dm) cnt.supM++; } else if (Math.abs(x) < 0.04) { if (dm) cnt[y < 0 ? 'midBotM' : 'midTopM']++; if (df) cnt[y < 0 ? 'midBotF' : 'midTopF']++; } else if (dm) cnt.otherM++; }
    console.log(`t ${(k * 2).toFixed(0)}ms F ${Fk.toFixed(0)} N (MOR ${(3 * Fk * 0.34 / (2 * H * H * H) / 1e6).toFixed(0)}) matrix@supports ${cnt.supM} mid-bottom ${cnt.midBotM} mid-top ${cnt.midTopM} other ${cnt.otherM}; fibres mid-bottom ${cnt.midBotF} mid-top ${cnt.midTopF}; kappa ${kM.toFixed(2)} fibre ${kF.toFixed(2)}`);
  }
  if (keep.has(k)) snaps.push({ t: k * 2e-3, buf: await s.read(), nose: c[2].p0[1] });
}
const ms = performance.now() - t0;
const MOR = 3 * peak * 0.34 / (2 * H * H * H), last = snaps[snaps.length - 1].buf;
const dmg = new Float32Array(n), fib = new Float32Array(n), cur = new Float32Array(n * 3), gone = new Uint8Array(n);
for (let i = 0; i < n; i++) { const b = i * R4; dmg[i] = last[b + 7]; fib[i] = last[b + 38]; cur.set(last.subarray(b, b + 3), i * 3); gone[i] = last[b + 3] > 99.5 || last[b + 3] < 0 ? 1 : 0; }
const F = fragments({ rest: f.pos, lattice: f.lattice, damage: dmg, current: cur, fibre: fib, grain: gf.grain, gone, dustPieces: true, sdf: (x, y, z) => Math.max(Math.abs(x) - L / 2, Math.abs(y - 0.04) - H / 2, Math.abs(z) - H / 2) });
// how far through its depth the fibres broke at mid-span, and the splits along the grain (matrix broken, fibres whole)
let broke = 0, mid = 0, split = 0; for (let i = 0; i < n; i++) { if (Math.abs(f.pos[i * 3]) < 0.01) { mid++; if (fib[i] > 0.5) broke++; } if (dmg[i] > 0.5 && fib[i] < 0.5) split++; }
const largest = F.pieces[0].cells / n;
const kind = largest > 0.8 ? 'greenstick (one piece, part-broken)' : 'brash (in two)';
console.log(JSON.stringify({ species, MOR: +(MOR / 1e6).toFixed(1), handbook: MOR_HB / 1e6, peakN: +peak.toFixed(0), pieces: F.solidCount, largest: +largest.toFixed(3), kind, fibresBrokenMidSpan: +(broke / mid).toFixed(2), splitAlongGrainParticles: split, seconds: +(ms / 1000).toFixed(0) }));
// a strip: the stick at six moments, from the front
const M = { ...F.mesh, rest: f.pos }, scene = new THREE.Scene(); scene.background = new THREE.Color(0.12, 0.125, 0.135);
scene.add(new THREE.HemisphereLight(0xdfe6ee, 0x30302c, 1.0)); const key = new THREE.DirectionalLight(0xfff4e6, 3); key.position.set(-1, 2, 2); scene.add(key);
const geo = fragmentGeometry(M, THREE), mat = fragmentMaterial(THREE, SOLIDS[species].look, { grainAxis: [1, 0, 0] }), mesh = new THREE.Mesh(geo, mat); scene.add(mesh);
const steel = new THREE.MeshStandardNodeMaterial({ color: 0x8a8f96, metalness: 1, roughness: 0.3 });
const cyl = (x, y) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.06, 32), steel); m.rotation.x = Math.PI / 2; m.position.set(x, y, 0); scene.add(m); return m; };
cyl(-0.17, 0.03 - r); cyl(0.17, 0.03 - r); const noseM = new THREE.Mesh(new THREE.CylinderGeometry(rN, rN, 0.06, 48), steel); noseM.rotation.x = Math.PI / 2; noseM.position.set(0, 0.05 + rN, 0); scene.add(noseM);
const W = 480, Hh = 300, cam = new THREE.PerspectiveCamera(30, W / Hh, 0.01, 10); cam.position.set(0.04, 0.02, 0.26); cam.lookAt(0, 0.035, 0);
const out = new Uint8Array(W * snaps.length * Hh * 4), rt = new THREE.RenderTarget(W, Hh, { samples: 4, colorSpace: THREE.SRGBColorSpace });
for (let k = 0; k < snaps.length; k++) {
  const X = skinVertices(M, snaps[k].buf); geo.attributes.position.array.set(X); vertexNormals(X, M.index, geo.attributes.normal.array);
  geo.attributes.position.needsUpdate = true; geo.attributes.normal.needsUpdate = true; noseM.position.y = snaps[k].nose;
  renderer.setRenderTarget(rt); renderer.render(scene, cam);
  const px = await renderer.readRenderTargetPixelsAsync(rt, 0, 0, W, Hh);
  for (let y = 0; y < Hh; y++) out.set(px.subarray(y * W * 4, (y + 1) * W * 4), (y * W * snaps.length + k * W) * 4);
}
renderer.setRenderTarget(null);
const file = A.out ?? `${ROOT}out/solids-bend-${species}.png`;
writeFileSync(file, encodePNG(out, W * snaps.length, Hh)); console.log(file, snaps.map(q => (q.t * 1000).toFixed(0) + 'ms').join(' '));
await closeGpu();
