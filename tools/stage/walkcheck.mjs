// node tools/stage/walkcheck.mjs <url> <outdir>: the keys' walk (web/src/stage/walk.js) tried in Chromium with real key
// presses, drags and the wheel. A key takes the camera from the tour and the Tour button gives it back; then over a
// minute about the room: up to the ice block, along the line and a run in front of it, up under the truss, a turn where
// it stands, a run out to the front, a run to the right wall and a whole turn there (the lens must not move, and must
// come back to the way it faced), the pitch held at 80 degrees either way, the wheel along the view (stopped by the
// wall, free the other way), down to knee height, a run back across the hall to the set pieces, and a live firing while
// walking. FIRE gives the orbit back (a drag moves the lens again) and a walking key takes it away; the fire panel's
// fields and Space keep their keys; after Tour a drag takes the camera and orbits. Every frame's lens is logged; at the
// end each logged place's distance to the set's surfaces (the meshes the walk keeps clear of, measured exactly, triangle
// by triangle), the hall's limits, and the walking speeds (not a drag's or the wheel's). Stills in <outdir>. One JSON
// line out; exit 1 if a check fails.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const [url, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
p.on('pageerror', e => errors.push(String(e).slice(0, 300)));
p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text().slice(0, 200)}`); });
await p.goto(url); await p.waitForFunction(() => window.__shatter?.ready, null, { timeout: 240000 });
const res = { grid: await p.evaluate(() => ({ cells: window.__shatter.walk.cells, ms: window.__shatter.walk.ms })), stills: [], fails: [] };
const fail = s => res.fails.push(s);
const cam = () => p.evaluate(() => { const S = window.__shatter, c = S.camera.position, d = S.camera.getWorldDirection(new S.THREE.Vector3()); return { mode: S.mode, look: S.walk.look, p: [c.x, c.y, c.z], d: [d.x, d.y, d.z], T: S.T }; });
const hold = async (keys, ms) => { for (const k of keys) await p.keyboard.down(k); await p.waitForTimeout(ms); for (const k of [...keys].reverse()) await p.keyboard.up(k); };
const still = async name => { const f = `${out}/${String(res.stills.length + 1).padStart(2, '0')}-${name}.png`; await p.screenshot({ path: f }); res.stills.push(f); };
// (a drag or the wheel: their frames are not the walk's, and their speeds are not checked)
const other = v => p.evaluate(v => { window.__other = v; }, v);
// (and both are damped: wait until the lens is still, up to 4 s)
const rest = async () => { let q = await cam(); for (let i = 0; i < 40; i++) { await p.waitForTimeout(100); const r = await cam(); if (dist(q.p, r.p) < 1e-7 && dist(q.d, r.d) < 1e-6) return; q = r; } };
const drag = async (dx, dy = 0) => { await other(true); await p.mouse.move(640 - dx / 2, 360 - dy / 2); await p.mouse.down(); await p.mouse.move(640 + dx / 2, 360 + dy / 2, { steps: 24 }); await p.mouse.up(); await p.waitForTimeout(300); await rest(); await other(false); };
const wheel = async (dy, n) => { await other(true); await p.mouse.move(640, 360); for (let k = 0; k < n; k++) { await p.mouse.wheel(0, dy); await p.waitForTimeout(60); } await p.waitForTimeout(300); await rest(); await other(false); };
const dist = (a, c) => Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]);
const r3 = a => a.map(v => +v.toFixed(3));
const settle = () => p.waitForTimeout(400);
// (how a drag turned the lens: where it moved to, the change in its heading across the floor and in its pitch, degrees)
const yawOf = d => Math.atan2(d[0], d[2]) * 180 / Math.PI, pitchOf = d => Math.asin(d[1]) * 180 / Math.PI;
const turned = (a, c) => ({ moved: +dist(a.p, c.p).toFixed(6), yaw: +((((yawOf(c.d) - yawOf(a.d)) % 360) + 540) % 360 - 180).toFixed(2), pitch: +(pitchOf(c.d) - pitchOf(a.d)).toFixed(3) });
const inPlace = (t, yaw) => t.moved <= 1e-6 && Math.abs(Math.abs(t.yaw) - yaw) < 0.5 && Math.abs(t.pitch) < 0.1;

// the tour: the hint up; a key takes the camera (and the walker's look), the Tour button gives both back
await p.waitForTimeout(1500);
res.hint = await p.evaluate(() => { const h = document.getElementById('sl-walk'); return h ? getComputedStyle(h).opacity : null; });
if (!(+res.hint > 0.3)) fail('no hint in the tour');
await still('tour-hint');
let a = await cam(); await hold(['KeyD'], 500); await p.waitForTimeout(400); let c = await cam();
res.take = { from: a.mode, to: c.mode, look: c.look, moved: +dist(a.p, c.p).toFixed(3) };
if (a.mode !== 'tour' || c.mode !== 'lab' || c.look !== 'first' || !(dist(a.p, c.p) > 0.3)) fail('a key did not take the camera from the tour');
await p.getByRole('button', { name: 'Tour', exact: true }).click(); await p.waitForTimeout(800);
c = await cam(); res.back = [c.mode, c.look]; if (c.mode !== 'tour' || c.look !== 'orbit') fail('the Tour button did not give the tour (and the orbit) back');
await hold(['KeyA'], 300); await p.waitForTimeout(300); if ((await cam()).mode !== 'lab') fail('a key did not take the camera again');

// the walk: from in front of the ice block, every frame logged (a phase number with it: FIRE places the lens itself)
await p.evaluate(() => {
  const S = window.__shatter; S.camera.position.set(5.0, 1.4, 2.5); S.controls.target.set(5.0, 1.3, 0); S.controls.update();
  const cm = S.camera, t = (window.__walkLog = []); window.__phase = 0;
  const tick = now => { const q = cm.position; t.push([now, q.x, q.y, q.z, S.mode, window.__phase, !!window.__other]); window.__walkRaf = requestAnimationFrame(tick); };
  window.__walkRaf = requestAnimationFrame(tick);
});
const t0 = Date.now();
await hold(['KeyW'], 3000); await settle(); res.ice = r3((await cam()).p); await still('stopped-at-the-ice');
await hold(['KeyS'], 1500); await hold(['KeyD'], 2000);
await p.keyboard.down('Shift'); await hold(['KeyD'], 1200); await still('running-along-the-line'); await hold(['KeyD'], 1600); await p.keyboard.up('Shift');
await hold(['KeyE'], 3000); await settle(); res.up = r3((await cam()).p); await still('up-under-the-truss');
// a half turn where it stands (half the frame's height dragged)
await rest(); a = await cam(); await drag(360); c = await cam();
res.halfTurn = turned(a, c);
if (!inPlace(res.halfTurn, 180)) fail('a drag did not turn the walker about where it stands');
await p.keyboard.down('Shift'); await hold(['KeyW'], 4500); await p.keyboard.up('Shift'); await settle(); res.front = r3((await cam()).p);
// to the right wall (a quarter turn, then a run), and a whole turn there in two halves
await drag(-180); await p.keyboard.down('Shift'); await hold(['KeyW'], 3500); await p.keyboard.up('Shift'); await rest();
a = await cam(); res.wall = r3(a.p);
if (a.p[0] < 30.4 - 0.05) fail(`the run did not reach the right wall's limit: x ${a.p[0].toFixed(3)}`);
await drag(360); const half = await cam(); await still('turned-round-at-the-wall');
await drag(360); c = await cam();
res.wallTurn = { half: turned(a, half), whole: turned(a, c) };
if (!inPlace(res.wallTurn.half, 180) || !inPlace(res.wallTurn.whole, 0)) fail('the whole turn at the wall moved the lens or did not come round');
// the pitch: held at 80 degrees either way, then level again
await drag(0, -300); const pu = pitchOf((await cam()).d); await drag(0, 320); const pd = pitchOf((await cam()).d); await drag(0, -160); const pl = pitchOf((await cam()).d);
res.pitch = [pu, pd, pl].map(v => +v.toFixed(2));
if (Math.abs(pu - 80) > 0.5 || Math.abs(pd + 80) > 0.5 || Math.abs(pl) > 1) fail('the pitch is not held at 80 degrees either way');
// the wheel: into the wall it stops; turned round, it moves along the view
a = await cam(); await wheel(-100, 4); c = await cam(); res.wheelWall = { x0: +a.p[0].toFixed(4), x1: +c.p[0].toFixed(4) };
if (c.p[0] > 30.4 + 1e-6) fail('the wheel took the lens past the wall');
await drag(360); a = await cam(); await wheel(-100, 4); c = await cam();
res.wheel = { moved: +dist(a.p, c.p).toFixed(3), along: +((c.p[0] - a.p[0]) * a.d[0] + (c.p[1] - a.p[1]) * a.d[1] + (c.p[2] - a.p[2]) * a.d[2]).toFixed(3) };
if (!(res.wheel.along > 0.8)) fail('the wheel did not move the lens along the view');
await hold(['KeyQ'], 4000); await settle(); res.knee = r3((await cam()).p);
// the lab from there at knee height (a turn right); back across the hall to the set pieces (a little way back left, then a long run)
await drag(82); await still('knee-height-from-the-wall'); await drag(-25); await p.keyboard.down('Shift'); await hold(['KeyW'], 7500); await p.keyboard.up('Shift'); await settle(); res.set = r3((await cam()).p);
await still('knee-height-at-the-set-pieces');
await hold(['KeyE'], 1000); await drag(60); await still('among-the-set-pieces');
await hold(['KeyA'], 2000); await hold(['ArrowDown'], 1500); await hold(['ArrowLeft'], 1500); await hold(['ArrowUp'], 1500); await settle();

// live firing while walking; FIRE gives the orbit back, and a walking key takes it away again
await p.getByRole('button', { name: 'Fire', exact: true }).click(); await p.waitForTimeout(400);
await p.selectOption('#sl-fire .tg', 'plate');
await p.evaluate(() => { window.__phase = 1; }); await p.click('#sl-fire .go');
await p.waitForFunction(() => window.__shatter.mode === 'fire' && window.__shatter.liveMs > 0, null, { timeout: 60000 }).catch(() => fail('the live run did not start'));
await p.waitForTimeout(300);
a = await cam(); await drag(120); c = await cam(); res.fireOrbit = { look: a.look, moved: +dist(a.p, c.p).toFixed(3) };
if (a.look !== 'orbit' || !(dist(a.p, c.p) > 0.05)) fail('FIRE did not give the orbit back');
await p.evaluate(() => { window.__phase = 2; });
const f0 = await cam(); await hold(['KeyS', 'KeyA'], 1500); await still('walking-while-firing'); await hold(['KeyD'], 1500); const f1 = await cam();
res.fire = { mode: f1.mode, look: f1.look, T0: f0.T, T1: f1.T, moved: +dist(f0.p, f1.p).toFixed(3), liveMs: await p.evaluate(() => window.__shatter.liveMs) };
if (f1.mode !== 'fire' || f1.look !== 'first' || !(f1.T > f0.T) || !(dist(f0.p, f1.p) > 0.3)) fail('no walk while firing');
await rest(); a = await cam(); await drag(120); c = await cam(); res.fireFirst = turned(a, c);
if (!inPlace(res.fireFirst, 60)) fail('after walking, a drag did not turn the walker where it stands');
res.walkSeconds = +((Date.now() - t0) / 1000).toFixed(1);

// keys in the panel's fields stay theirs; Space stays play and pause
await p.waitForTimeout(1000); await p.focus('#sl-fire .sp'); a = await cam();
for (let k = 0; k < 3; k++) await p.keyboard.press('ArrowRight');
await hold(['KeyW'], 400); await p.waitForTimeout(300); c = await cam();
res.field = { speed: await p.inputValue('#sl-fire .sp'), moved: +dist(a.p, c.p).toFixed(4) };
if (res.field.speed !== '43' || dist(a.p, c.p) > 1e-6) fail('keys in the fire panel moved the camera, or the range did not take them');
await p.evaluate(() => document.activeElement.blur()); await p.waitForTimeout(500);
const playText = () => p.evaluate(() => document.querySelector('#sl-bar2 button').textContent);
const pt0 = await playText(); a = await cam(); await p.keyboard.press('Space'); await p.waitForTimeout(300); const pt1 = await playText(); c = await cam();
res.space = { before: pt0, after: pt1, moved: +dist(a.p, c.p).toFixed(4) };
if (pt0 === pt1 || dist(a.p, c.p) > 1e-6) fail('Space did not stay play and pause');
// after Tour, a drag takes the camera with the orbit's look, and the next drag swings it about the target
await p.evaluate(() => { window.__phase = 3; });
await p.getByRole('button', { name: 'Tour', exact: true }).click(); await p.waitForTimeout(800);
await drag(120); a = await cam(); await drag(120); c = await cam();
res.tourOrbit = { mode: a.mode, look: a.look, moved: +dist(a.p, c.p).toFixed(3) };
if (a.mode !== 'lab' || a.look !== 'orbit' || c.look !== 'orbit' || !(dist(a.p, c.p) > 0.05)) fail('after Tour a drag did not take the camera and orbit');

// the log: limits, speeds, steps; and the clearance, exactly
const an = await p.evaluate(() => {
  cancelAnimationFrame(window.__walkRaf);
  const S = window.__shatter, T = S.THREE, L = window.__walkLog.filter(q => q[5] !== 3);
  let vmax = 0, dvmax = 0, lastV = null, frames = 0; const jumps = [];
  for (let i = 1; i < L.length; i++) {
    const dt = (L[i][0] - L[i - 1][0]) / 1000; if (!(dt > 0)) continue;
    const v = Math.hypot(L[i][1] - L[i - 1][1], L[i][2] - L[i - 1][2], L[i][3] - L[i - 1][3]) / dt;
    if (L[i][5] !== L[i - 1][5] || L[i][5] === 1 || L[i][6] || L[i - 1][6]) { lastV = null; continue; }   // (FIRE places the lens; a drag, the wheel)
    if (v > 4.5 * 1.05 && jumps.length < 5) jumps.push({ i, phase: L[i][5], mode: L[i][4], dt: +(dt * 1000).toFixed(1), from: L[i - 1].slice(1, 4).map(x => +x.toFixed(2)), to: L[i].slice(1, 4).map(x => +x.toFixed(2)) });
    vmax = Math.max(vmax, v); if (lastV !== null) dvmax = Math.max(dvmax, Math.abs(v - lastV)); lastV = v; frames++;
  }
  const lo = { x: 1e9, y: 1e9, z: 1e9 }, hi = { x: -1e9, y: -1e9, z: -1e9 };
  // (the hall less 0.3 m, knee height to 0.3 m under the roof: stage/room.js hallOf, stage/walk.js)
  let out = 0; for (const q of L) if (q[5] === 0 && (q[1] < -23.7 - 1e-6 || q[1] > 30.4 + 1e-6 || q[2] < 0.5 - 1e-6 || q[2] > 10.2 + 1e-6 || q[3] < -7.1 - 1e-6 || q[3] > 19.7 + 1e-6)) out++;
  for (const q of L) { lo.x = Math.min(lo.x, q[1]); lo.y = Math.min(lo.y, q[2]); lo.z = Math.min(lo.z, q[3]); hi.x = Math.max(hi.x, q[1]); hi.y = Math.max(hi.y, q[2]); hi.z = Math.max(hi.z, q[3]); }
  // the set's triangles (as the walk takes them) and the targets' boxes
  const tris = [], M = new T.Vector3(), lab = S.scene.getObjectByName('lab');
  lab.updateMatrixWorld(true);
  lab.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh || o.userData.moving) return;
    for (let q = o; q; q = q.parent) if (!q.visible || q.userData.moving) return;
    const pos = o.geometry.attributes.position, idx = o.geometry.index, n = idx ? idx.count : pos.count;
    for (let t = 0; t + 2 < n; t += 3) for (let k = 0; k < 3; k++) { M.fromBufferAttribute(pos, idx ? idx.getX(t + k) : t + k).applyMatrix4(o.matrixWorld); tris.push(M.x, M.y, M.z); }
  });
  const tri = new T.Triangle(), P = new T.Vector3(), C = new T.Vector3();
  let worst = { d: 1e9 }, n = 0;
  for (let i = 0; i < L.length; i += 3) {
    const q = L[i]; if (q[2] < 0.3) continue; n++;
    let best = 1e9;
    for (let t = 0; t < tris.length; t += 9) {
      const x0 = Math.min(tris[t], tris[t + 3], tris[t + 6]), x1 = Math.max(tris[t], tris[t + 3], tris[t + 6]);
      if (q[1] < x0 - 0.5 || q[1] > x1 + 0.5) continue;
      const z0 = Math.min(tris[t + 2], tris[t + 5], tris[t + 8]), z1 = Math.max(tris[t + 2], tris[t + 5], tris[t + 8]);
      if (q[3] < z0 - 0.5 || q[3] > z1 + 0.5) continue;
      const y0 = Math.min(tris[t + 1], tris[t + 4], tris[t + 7]), y1 = Math.max(tris[t + 1], tris[t + 4], tris[t + 7]);
      if (q[2] < y0 - 0.5 || q[2] > y1 + 0.5) continue;
      if (y1 < 0.01) continue;
      tri.a.fromArray(tris, t); tri.b.fromArray(tris, t + 3); tri.c.fromArray(tris, t + 6);
      tri.closestPointToPoint(P.set(q[1], q[2], q[3]), C); best = Math.min(best, C.distanceTo(P));
    }
    if (best < worst.d) worst = { d: best, at: [q[1], q[2], q[3]] };
  }
  return { jumps, out, frames, logged: L.length, vmax, dvmax, lo, hi, clearance: worst.d, clearAt: worst.at, sampled: n, tris: tris.length / 9 };
});
res.log = { jumps: an.jumps, outside: an.out, frames: an.frames, sampled: an.sampled, tris: an.tris, vmax: +an.vmax.toFixed(2), dvmax: +an.dvmax.toFixed(2), lo: Object.values(an.lo).map(v => +v.toFixed(2)), hi: Object.values(an.hi).map(v => +v.toFixed(2)), clearance: +an.clearance.toFixed(3), clearAt: an.clearAt?.map(v => +v.toFixed(2)) };
if (an.out) fail(`${an.out} frames outside the hall's limits`);
if (an.vmax > 4.5 * 1.05) fail(`a step faster than a run: ${an.vmax.toFixed(2)} m/s`);
if (an.clearance < 0.04) fail(`the lens came within ${an.clearance.toFixed(3)} m of the set`);
res.errors = [...new Set(errors)];
if (res.errors.length) fail('console errors or warnings');
console.log(JSON.stringify(res));
await b.close();
process.exit(res.fails.length ? 1 : 0);
