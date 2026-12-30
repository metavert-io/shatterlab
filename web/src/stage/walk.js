// Walking the lab with the keys. W and S go forward and back along the view's direction across the floor, A and D to
// the sides, E up and Q or C down; the arrow keys as W, A, S and D; Shift three times as fast. The camera and the
// orbit's target move together, so drag-to-look turns about wherever you have walked to. 1.5 m/s, eased in and out
// (0.15 s), so a tap is a short glide and not a jump. (Space stays play and pause: main.js.)
// Once a walking key has the camera, the look is a walker's: a drag turns the camera where it stands (yaw, and pitch to
// 80 degrees either way, at the orbit's sensitivity: the frame's height dragged is a whole turn) and the wheel moves it
// along the view, through the same limits and the same grid. The orbit about a target comes back when the camera is put
// on a station: the tour (its button) or FIRE (walk.orbit()).
// It stays in the hall: 0.3 m in from its walls, from knee height (0.5 m) to 0.3 m under the roof. And it never walks
// into the set: once the page has loaded, the set's meshes (the stands and rigs, the props, the backdrop, the room's
// columns and trusses) and the targets at rest are marked in a grid of 10 cm cells, and a step that would bring the lens
// within 10 cm of a marked cell is not taken, each axis on its own, so the camera slides along what it meets (from a
// place already that close, such as a tour camera's, only steps out of it are taken). The near plane is 2 cm: nothing
// is clipped.
// The keys are left alone while a text field or the fire panel has focus, and with Cmd, Ctrl or Alt held.
//
//   const walk = createWalk({ THREE, camera, controls, scene, dom })   (stage/app.js; dom: the canvas, for the walker's
//   drag and wheel)
//   walk.update(dt) each frame before the controls, walk.settle() after them; walk.prepare() once the page has
//   loaded (the grid: tens of ms, behind the loading screen)
//   walk.focus(dt) the lens's focus distance while the camera is the user's (null before the grid)
//   walk.bind({ take, free, floor })   take(): the keys take the camera from the tour, as a drag does; free(): the
//                               camera is the user's (not the tour's) now; floor: set.js's floorOpen, eased to 1 while
//                               the camera is the user's and put back to 0 the moment it is not
//   walk.orbit()                the orbit's look again (the camera was put on a station)
//   walk.look                   'orbit' or 'first'
//   walk.info: { cells, ms, focus, look, near([x, y, z]) } (the grid: marked cells, the time it took; the focus last
//              set; the look; the marked cells within 10 cm of a place) for scripted checks
import { lab } from '../shared/lab.js';
import { hallOf } from './room.js';

const SPEED = 1.5, FAST = 3, EASE = 0.15, WALL = 0.3, KNEE = 0.5, ROOF = 0.3, CELL = 0.1, CLEAR = 0.1, STEP = 0.05;
const KEYS = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r', KeyE: 'u', KeyQ: 'd', KeyC: 'd' };
const CSS = `#sl-walk{left:50%;bottom:66px;transform:translateX(-50%);font-size:11px;letter-spacing:.2em;text-transform:uppercase;opacity:.55;transition:opacity 1.2s ease;white-space:nowrap}
#sl-walk.gone{opacity:0}@media (hover:none),(max-width:760px){#sl-walk{display:none}}`;

export function createWalk({ THREE, camera, controls, scene, dom }) {
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  const hint = document.createElement('div'); hint.id = 'sl-walk'; hint.className = 'sl-ui'; hint.textContent = 'WASD to move · drag to look'; document.body.append(hint);
  let take = () => {}, free = () => true, floor = null, grid = null, moved = false, fast = false;
  const held = new Set(), info = { cells: 0, ms: 0, look: 'orbit' };
  const hall = hallOf(lab), lo = [hall.left + WALL, KNEE, hall.back + WALL], hi = [hall.right - WALL, hall.H - ROOF, hall.front - WALL];

  // (a key is the page's unless a field or the fire panel has it: a select's letters, a range's arrows)
  const busy = t => t && t !== document.body && (t.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName) || !!t.closest?.('#sl-fire'));
  const drop = () => { held.clear(); fast = false; };
  addEventListener('keydown', e => {
    fast = e.shiftKey;
    if (e.key === 'Meta') { drop(); return; }   // (macOS sends no keyup for a key let go while Cmd is down)
    if (!KEYS[e.code] || e.metaKey || e.ctrlKey || e.altKey || busy(e.target)) return;
    held.add(e.code); e.preventDefault();
  });
  addEventListener('keyup', e => { fast = e.shiftKey; held.delete(e.code); });
  addEventListener('blur', drop);
  document.addEventListener('visibilitychange', () => { if (document.hidden) drop(); });
  const on = c => { for (const k of held) if (KEYS[k] === c) return 1; return 0; };

  // the grid: how many marked cells lie within CLEAR of q (0: clear)
  const near = q => {
    if (!grid) return 0;
    const { o, n, bits } = grid, a = [0, 0, 0], b = [0, 0, 0];
    for (let k = 0; k < 3; k++) { a[k] = Math.max(0, Math.floor((q[k] - CLEAR - o[k]) / CELL)); b[k] = Math.min(n[k] - 1, Math.floor((q[k] + CLEAR - o[k]) / CELL)); if (a[k] > b[k]) return 0; }
    let c = 0;
    for (let y = a[1]; y <= b[1]; y++) for (let z = a[2]; z <= b[2]; z++) for (let x = a[0]; x <= b[0]; x++) {
      const id = (y * n[2] + z) * n[0] + x;
      if (!(bits[id >>> 5] & (1 << (id & 31)))) continue;
      const x0 = o[0] + x * CELL, y0 = o[1] + y * CELL, z0 = o[2] + z * CELL;
      const dx = Math.max(x0 - q[0], 0, q[0] - x0 - CELL), dy = Math.max(y0 - q[1], 0, q[1] - y0 - CELL), dz = Math.max(z0 - q[2], 0, q[2] - z0 - CELL);
      if (dx * dx + dy * dy + dz * dz < CLEAR * CLEAR) c++;
    }
    return c;
  };

  function prepare() {
    const t0 = performance.now(), m = CLEAR + CELL;
    const o = [lo[0] - m, 0.05, lo[2] - m], n = [0, 1, 2].map(k => Math.ceil((hi[k] + m - o[k]) / CELL));
    const bits = new Uint32Array(Math.ceil((n[0] * n[1] * n[2]) / 32));
    const top = [o[0] + n[0] * CELL, o[1] + n[1] * CELL, o[2] + n[2] * CELL];
    const mark = (x, y, z) => {
      const ix = Math.floor((x - o[0]) / CELL), iy = Math.floor((y - o[1]) / CELL), iz = Math.floor((z - o[2]) / CELL);
      if (ix < 0 || iy < 0 || iz < 0 || ix >= n[0] || iy >= n[1] || iz >= n[2]) return;
      const id = (iy * n[2] + iz) * n[0] + ix; bits[id >>> 5] |= 1 << (id & 31);
    };
    // a triangle: points over it no further apart than STEP along its two shorter-product edges, each marking its cell
    // (a triangle all under 1 cm is the floor's or a tape mark's: the camera never goes that low)
    const P = new Float64Array(9);
    const tri = () => {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = P;
      if (ay < 0.01 && by < 0.01 && cy < 0.01) return;
      if (Math.max(ax, bx, cx) < o[0] || Math.min(ax, bx, cx) > top[0] || Math.max(ay, by, cy) < o[1] || Math.min(ay, by, cy) > top[1] || Math.max(az, bz, cz) < o[2] || Math.min(az, bz, cz) > top[2]) return;
      const lab2 = Math.hypot(bx - ax, by - ay, bz - az), lac = Math.hypot(cx - ax, cy - ay, cz - az), lbc = Math.hypot(cx - bx, cy - by, cz - bz);
      // (from the corner whose two edges' product is least: a long sliver is a few rows, not a square of points)
      let px = ax, py = ay, pz = az, ux = bx - ax, uy = by - ay, uz = bz - az, wx = cx - ax, wy = cy - ay, wz = cz - az, lu = lab2, lw = lac;
      if (lab2 * lbc < lu * lw && lab2 * lbc <= lac * lbc) { px = bx; py = by; pz = bz; ux = ax - bx; uy = ay - by; uz = az - bz; wx = cx - bx; wy = cy - by; wz = cz - bz; lu = lab2; lw = lbc; }
      else if (lac * lbc < lu * lw) { px = cx; py = cy; pz = cz; ux = ax - cx; uy = ay - cy; uz = az - cz; wx = bx - cx; wy = by - cy; wz = bz - cz; lu = lac; lw = lbc; }
      const ni = Math.max(1, Math.ceil(lu / STEP)), nj = Math.max(1, Math.ceil(lw / STEP));
      for (let i = 0; i <= ni; i++) {
        const s = i / ni;
        for (let j = 0; j <= nj; j++) { const t = j / nj; if (s + t > 1 + 1e-9) break; mark(px + ux * s + wx * t, py + uy * s + wy * t, pz + uz * s + wz * t); }
      }
    };
    const v = new THREE.Vector3(), I = new THREE.Matrix4();
    const set = scene.getObjectByName('lab');
    set?.updateMatrixWorld(true);
    set?.traverse(ob => {
      if (!ob.isMesh || ob.isInstancedMesh || ob.isSkinnedMesh || ob.userData.moving || !ob.geometry?.attributes?.position) return;
      for (let q = ob; q; q = q.parent) if (!q.visible || q.userData.moving) return;
      const pos = ob.geometry.attributes.position, idx = ob.geometry.index, M = ob.matrixWorld, flat = M.equals(I);
      const count = idx ? idx.count : pos.count;
      const at = (k, i) => { if (flat) { P[k] = pos.getX(i); P[k + 1] = pos.getY(i); P[k + 2] = pos.getZ(i); } else { v.fromBufferAttribute(pos, i).applyMatrix4(M); P[k] = v.x; P[k + 1] = v.y; P[k + 2] = v.z; } };
      for (let t = 0; t + 2 < count; t += 3) {
        at(0, idx ? idx.getX(t) : t); at(3, idx ? idx.getX(t + 1) : t + 1); at(6, idx ? idx.getX(t + 2) : t + 2);
        tri();
      }
    });
    // the targets at rest (in the stations' own groups, which break and move: their boxes from the layout), every cell
    // a box overlaps; a wall on the floor by its size
    const fillBox = (a, b) => {
      for (let y = Math.max(0, Math.floor((a[1] - o[1]) / CELL)); y <= Math.min(n[1] - 1, Math.floor((b[1] - o[1]) / CELL)); y++)
        for (let z = Math.max(0, Math.floor((a[2] - o[2]) / CELL)); z <= Math.min(n[2] - 1, Math.floor((b[2] - o[2]) / CELL)); z++)
          for (let x = Math.max(0, Math.floor((a[0] - o[0]) / CELL)); x <= Math.min(n[0] - 1, Math.floor((b[0] - o[0]) / CELL)); x++) { const id = (y * n[2] + z) * n[0] + x; bits[id >>> 5] |= 1 << (id & 31); }
    };
    for (const s of lab.stations) {
      const c = s.centre, t = s.target;
      if (t?.min && t?.max) fillBox(c.map((x, k) => x + t.min[k]), c.map((x, k) => x + t.max[k]));
      const sz = s.set?.size;
      if ((s.set?.kind === 'racking' || s.set?.kind === 'wreck') && Array.isArray(sz)) fillBox([c[0] - sz[0] / 2, 0, c[2] - sz[2] / 2], [c[0] + sz[0] / 2, sz[1], c[2] + sz[2] / 2]);
      if (s.set?.kind === 'beam' && Array.isArray(sz)) fillBox(c.map((x, k) => x - sz[k] / 2), c.map((x, k) => x + sz[k] / 2));
    }
    grid = { o, n, bits };
    let cells = 0; for (const w of bits) { let x = w; while (x) { x &= x - 1; cells++; } }
    info.cells = cells; info.ms = +(performance.now() - t0).toFixed(1);
  }

  const vel = new THREE.Vector3(), want = new THREE.Vector3(), f = new THREE.Vector3(), up = new THREE.Vector3(), pre = new THREE.Vector3();
  function update(dt) {
    if (!free()) { toOrbit(); focusNow = 0; if (floor) floor.value = 0; }   // (taken from the tour, the focus starts where the view's centre is)
    else if (floor && floor.value < 1) floor.value = floor.value > 0.999 ? 1 : floor.value + (1 - floor.value) * (1 - Math.exp(-dt / 0.4));
    walkStep(dt);
    lookStep(dt);
    pre.copy(camera.position);
  }

  // the walker's look: the controls let go of the input (and of their limit on looking up); a drag turns the target
  // about the lens, the wheel moves the lens along the view. Damped as the orbit is: a share of what is left each frame
  const POLAR = controls.maxPolarAngle, PITCH = 80 * Math.PI / 180, off = new THREE.Vector3(), fwd = new THREE.Vector3();
  let look = 'orbit', drag = null, yawLeft = 0, pitchLeft = 0, wheelLeft = 0;
  const toFirst = () => { if (look === 'first') return; look = 'first'; api.look = info.look = look; controls.enabled = false; controls.maxPolarAngle = Math.PI; };
  function toOrbit() { if (look === 'orbit') return; look = 'orbit'; api.look = info.look = look; controls.enabled = true; controls.maxPolarAngle = POLAR; drag = null; yawLeft = pitchLeft = wheelLeft = 0; }
  dom?.addEventListener('pointerdown', e => { if (look !== 'first' || !free() || e.button !== 0) return; drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; dom.setPointerCapture?.(e.pointerId); });
  dom?.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const h = dom.clientHeight || innerHeight;
    yawLeft -= 2 * Math.PI * (e.clientX - drag.x) / h; pitchLeft -= 2 * Math.PI * (e.clientY - drag.y) / h; drag.x = e.clientX; drag.y = e.clientY;
  });
  const up2 = e => { if (drag && e.pointerId === drag.id) { dom.releasePointerCapture?.(e.pointerId); drag = null; } };
  dom?.addEventListener('pointerup', up2); dom?.addEventListener('pointercancel', up2);
  dom?.addEventListener('wheel', e => { if (look !== 'first' || !free()) return; e.preventDefault(); wheelLeft -= e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 600 : 1) * 0.003; }, { passive: false });
  function lookStep(dt) {
    if (look !== 'first') return;
    if (yawLeft || pitchLeft) {
      const k = controls.enableDamping ? controls.dampingFactor : 1, dy = yawLeft * k, dp = pitchLeft * k;
      yawLeft = Math.abs(yawLeft - dy) < 1e-6 ? 0 : yawLeft - dy; pitchLeft = Math.abs(pitchLeft - dp) < 1e-6 ? 0 : pitchLeft - dp;
      const p = camera.position, t = controls.target; off.copy(t).sub(p);
      const D = Math.max(off.length(), 0.25), yaw = Math.atan2(off.x, off.z) + dy, want = Math.asin(Math.min(1, Math.max(-1, off.y / D))) + dp;
      const pitch = Math.min(PITCH, Math.max(-PITCH, want));
      if (pitch !== want) pitchLeft = 0;   // (held at the limit, what is left of the drag is dropped: the way back is at once)
      t.set(p.x + D * Math.cos(pitch) * Math.sin(yaw), p.y + D * Math.sin(pitch), p.z + D * Math.cos(pitch) * Math.cos(yaw));
    }
    if (wheelLeft) {
      const s = wheelLeft * (1 - Math.exp(-dt / 0.12));
      wheelLeft = Math.abs(wheelLeft - s) < 1e-4 ? 0 : wheelLeft - s;
      camera.getWorldDirection(fwd);
      const b = moveBy([fwd.x * s, fwd.y * s, fwd.z * s]);
      if (b[0] && b[1] && b[2]) wheelLeft = 0;
    }
  }
  // the orbit (a drag, the wheel, its damping) kept in the hall too while the camera is the user's: a step of it that
  // would take the lens further out past a wall, the roof or knee height stops there, the lens still turned to the
  // target (each axis on its own, as the walk: a lens that FIRE or the tour left outside only comes in). The set is
  // not walled off from the orbit: swinging about a station passes its neighbours' stands as it always has
  function settle() {
    if (!free()) return;
    const p = camera.position;
    if (p.equals(pre)) return;
    let moved = false;
    for (let k = 0; k < 3; k++) {
      const a = pre.getComponent(k), x = Math.min(Math.max(p.getComponent(k), Math.min(lo[k], a)), Math.max(hi[k], a));
      if (x !== p.getComponent(k)) { p.setComponent(k, x); moved = true; }
    }
    if (moved) camera.lookAt(controls.target);
  }
  function walkStep(dt) {
    if (!held.size && vel.lengthSq() === 0) return;
    if (held.size && !free()) take();
    if (!free()) { vel.set(0, 0, 0); return; }
    if (held.size) toFirst();
    // the floor's forward: the view's direction across the floor (looking straight down, the frame's top)
    camera.getWorldDirection(f); f.y = 0;
    if (f.lengthSq() < 0.04) { up.set(0, 1, 0).applyQuaternion(camera.quaternion); f.x += up.x; f.z += up.z; }
    f.normalize();
    const fw = on('f') - on('b'), sd = on('r') - on('l'), vt = on('u') - on('d');
    want.set(f.x * fw - f.z * sd, 0, f.z * fw + f.x * sd);
    if (want.lengthSq() > 1) want.normalize();
    want.y = vt; want.multiplyScalar(SPEED * (fast ? FAST : 1));
    vel.lerp(want, 1 - Math.exp(-dt / EASE));
    if (!held.size && vel.lengthSq() < 1e-4) { vel.set(0, 0, 0); return; }   // (let go, it settles: under 1 cm/s)
    const b = moveBy([vel.x * dt, vel.y * dt, vel.z * dt]);
    for (let k = 0; k < 3; k++) if (b[k]) vel.setComponent(k, 0);
    if (!moved && (vel.x || vel.y || vel.z)) { moved = true; hint.classList.add('gone'); setTimeout(() => hint.remove(), 1400); }
  }
  // the lens (and the target with it) moved by d through the hall's limits and the grid, in steps of 5 cm at most (a
  // long frame at a run does not step over a thin pane), each axis on its own; which axes were stopped
  function moveBy(d) {
    const p = camera.position, cur = [p.x, p.y, p.z], stop = [false, false, false];
    const sub = Math.max(1, Math.ceil(Math.hypot(d[0], d[1], d[2]) / (CLEAR / 2)));
    let occ = near(cur);
    for (let i = 0; i < sub; i++) {
      for (const k of [0, 2, 1]) {
        const dk = d[k] / sub;
        if (!dk || stop[k]) continue;
        const q = cur.slice(); q[k] = Math.min(Math.max(cur[k] + dk, Math.min(lo[k], cur[k])), Math.max(hi[k], cur[k]));
        const oq = q[k] === cur[k] ? occ : near(q);
        if (oq === 0 || oq <= occ) { if (q[k] !== cur[k] + dk) stop[k] = true; cur[k] = q[k]; occ = oq; }
        else stop[k] = true;
      }
    }
    const dx = cur[0] - p.x, dy = cur[1] - p.y, dz = cur[2] - p.z;
    if (dx || dy || dz) { p.set(cur[0], cur[1], cur[2]); controls.target.x += dx; controls.target.y += dy; controls.target.z += dz; }
    return stop;
  }

  // the lens's focus while the camera is the user's: the distance along the view to the first thing in it (the grid's
  // first marked cell, else the hall's walls, roof or floor), eased over 0.3 s as an autofocus would; walking, the
  // orbit's target is a point in the air 2.5 m ahead, and a focus held there left everything past 4 m soft. Orbiting a
  // station, the view's centre is the station: as before. null until the grid is made
  let focusNow = 0;
  const dir = new THREE.Vector3(), bmin = [hall.left, 0, hall.back], bmax = [hall.right, hall.H, hall.front + 10];
  const marked = (x, y, z) => {
    const { o, n, bits } = grid, ix = Math.floor((x - o[0]) / CELL), iy = Math.floor((y - o[1]) / CELL), iz = Math.floor((z - o[2]) / CELL);
    if (ix < 0 || iy < 0 || iz < 0 || ix >= n[0] || iy >= n[1] || iz >= n[2]) return false;
    const id = (iy * n[2] + iz) * n[0] + ix; return !!(bits[id >>> 5] & (1 << (id & 31)));
  };
  function focus(dt) {
    if (!grid) return null;
    const p = camera.position; camera.getWorldDirection(dir);
    let exit = 80;
    for (let k = 0; k < 3; k++) { const d = dir.getComponent(k); if (Math.abs(d) > 1e-9) { const t = ((d > 0 ? bmax[k] : bmin[k]) - p.getComponent(k)) / d; if (t > 0) exit = Math.min(exit, t); } }
    let hit = exit;
    for (let t = STEP; t < exit; t += STEP) if (marked(p.x + dir.x * t, p.y + dir.y * t, p.z + dir.z * t)) { hit = t; break; }
    const want = Math.max(0.25, hit);
    focusNow = focusNow > 0 ? focusNow + (want - focusNow) * (1 - Math.exp(-dt / 0.3)) : want;
    info.focus = +focusNow.toFixed(3);
    return focusNow;
  }

  info.near = q => near(q);   // (for scripted checks: how many marked cells lie within 10 cm of [x, y, z])
  const api = { update, settle, focus, prepare, info, look, orbit: () => toOrbit(), bind(o) { take = o.take ?? take; free = o.free ?? free; floor = o.floor ?? floor; } };
  return api;
}
