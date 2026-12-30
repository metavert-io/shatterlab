// The wrecking ball's wall: when and where each mortar joint opened, for the smoke dust's mortar fines. Read from BONDS'
// bake (the one the lab's wreck station plays, web/src/shared/lab.json: data/bonds/wreck-5) with BONDS' own reading of it (web/src/bonds/joints.js, jointBreaks: a joint has
// opened once its two faces are 1 mm apart), written small for the page: web/src/solids/wreck-joints.json.
//   node tools/solids/wreck-joints.mjs [--data web/public/data]
// Each joint that parted: [t (s, the wall's time, when it opened, below), x, y, z (m: where its dust comes out then, the
// middle of its end on the wall's face it opened at), area (its face, m^2), vx, vy, vz (its two bricks' speed then,
// averaged, m/s), nx, ny, nz (the way out of that face, a unit vector), tw, xw, yw, zw (when that end had opened WIDE, or
// the bake's end, and where it was then: its mortar falls out between the two)]. `source` names the bake it was read from (its bytes, frames, pieces, events,
// its hit's time): the page uses the joints only with a bake whose events and hit agree.
import { readFileSync, writeFileSync } from 'node:fs';
import { jointBreaks } from '../../web/src/bonds/joints.js';
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const root = new URL('../../', import.meta.url).pathname, lab = JSON.parse(readFileSync(`${root}web/src/shared/lab.json`, 'utf8'));
const row = (lab.stations ?? lab).find?.(s => s.id === 'wreck') ?? null, bake = (row?.data ?? 'data/bonds/wreck-5/').replace(/^data\//, '');
const dir = `${root}${arg('--data', 'web/public/data')}/${bake.replace(/\/?$/, '/')}`;
const meta = JSON.parse(readFileSync(dir + 'meta.json', 'utf8'));
const f32 = n => { const b = readFileSync(dir + n); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); };
const P = f32('geo_pos'), I = (b => new Uint16Array(b.buffer, b.byteOffset, b.byteLength / 2))(readFileSync(dir + 'geo_piece')), xf = f32('xf');
const times = meta.timesFile ? f32(meta.timesFile) : null, nf = times ? Math.min(times.length, meta.frames) : meta.frames;
const frameTime = f => (times ? times[Math.min(nf - 1, f)] : f / meta.fps), np = meta.pieces;
const list = []; let s = 0;
for (let k = 0; k < np; k++) { let e = s; while (e < I.length && I[e] === k) e++; list.push({ position: P.slice(s * 3, e * 3) }); s = e; }
// (jointBreaks makes the page's texture too: a stand-in for three's DataTexture here)
const THREE = { DataTexture: class { constructor(data) { this.data = data; } }, RGBAFormat: 0, FloatType: 0, NearestFilter: 0 };
const { pairs } = jointBreaks(THREE, list, xf, np, frameTime, nf, meta.lengthAxis ?? 2, meta.pieceBrick);
const placeAt = (f, k, pl) => {
  const i = (f * np + k) * 7, qx = xf[i + 3], qy = xf[i + 4], qz = xf[i + 5], qw = xf[i + 6], [vx, vy, vz] = pl;
  const tx = 2 * (qy * vz - qz * vy), ty = 2 * (qz * vx - qx * vz), tz = 2 * (qx * vy - qy * vx);
  return [vx + qw * tx + (qy * tz - qz * ty) + xf[i], vy + qw * ty + (qz * tx - qx * tz) + xf[i + 1], vz + qw * tz + (qx * ty - qy * tx) + xf[i + 2]];
};
const localOf = (k, p) => {
  const i = k * 7, qx = -xf[i + 3], qy = -xf[i + 4], qz = -xf[i + 5], qw = xf[i + 6], vx = p[0] - xf[i], vy = p[1] - xf[i + 1], vz = p[2] - xf[i + 2];
  const tx = 2 * (qy * vz - qz * vy), ty = 2 * (qz * vx - qx * vz), tz = 2 * (qx * vy - qy * vx);
  return [vx + qw * tx + (qy * tz - qz * ty), vy + qw * ty + (qz * tx - qx * tz), vz + qw * tz + (qx * ty - qy * tx)];
};
// (a joint gives its dust once it has parted, not when it first cracks: its two faces PART apart at its middle, half
// its 10 mm bed (chosen), so the mortar between has lost hold of a brick and crumbles; a joint that cracks its 1 mm and
// holds, as the wall's standing ends do, puts next to nothing in the air)
const PART = 0.005;
// (a joint's mortar falls out of it as its open end widens from PART to WIDE, its own 10 mm bed and as much again
// (chosen): in this bake the far face's first joints take 26-314 ms to (the 10th to 90th percentiles, median 66 ms), all
// of them 30-599 ms (median 90 ms); one that never opens that wide, until the bake's end)
const WIDE = 0.02;
const r = (x, d = 4) => +x.toFixed(d), joints = [];
let held = 0, slipped = 0;
for (const p of pairs) {
  const c = [0, 0, 0]; c[p.axis] = p.at; c[p.along] = (p.lo + p.hi) / 2; c[p.across] = (p.face[0] + p.face[1]) / 2;
  const la = localOf(p.a, c), lb = localOf(p.b, c);
  let f0 = -1;
  for (let f = p.f; f < nf; f++) { const oa = placeAt(f, p.a, la), ob = placeAt(f, p.b, lb); if (Math.hypot(oa[0] - ob[0], oa[1] - ob[1], oa[2] - ob[2]) > PART) { f0 = Math.min(nf - 2, f); break; } }
  if (f0 < 0) { held++; continue; }
  // (where its dust comes out, and when: its mortar is held in until the joint opens at one of its two ends on the
  // wall's faces, its bricks there PART apart across it (along its normal: a crack a pixel wide from the tour's camera,
  // 4.6 m off, not a slip of one brick past the other, which leaves the joint closed); the end that opens first, at its
  // middle then. A joint that only slips, never opening at either end, gives its dust where the ball drove its bricks in,
  // on the struck face, when it parted. Its way out: across the wall toward that end, turned as brick a is; its speed:
  // its bricks', averaged, at its middle)
  const ends = p.face.map(z => { const e = [...c]; e[p.across] = z; return [localOf(p.a, e), localOf(p.b, e)]; });
  const nRest = [0, 0, 0]; nRest[p.axis] = 1;
  const turn = (f, v) => { const o = placeAt(f, p.a, [0, 0, 0]), q = placeAt(f, p.a, v); return q.map((x, k) => x - o[k]); };
  let fo = -1, side = 0;
  for (let f = p.f; f < nf && fo < 0; f++) {
    const n = turn(f, nRest);
    const gaps = ends.map(([ea, eb]) => { const A = placeAt(f, p.a, ea), B = placeAt(f, p.b, eb); return Math.abs((A[0] - B[0]) * n[0] + (A[1] - B[1]) * n[1] + (A[2] - B[2]) * n[2]); });
    if (Math.max(...gaps) > PART) { fo = Math.min(nf - 2, f); side = gaps[1] > gaps[0] ? 1 : 0; }
  }
  const slip = fo < 0;
  if (slip) { fo = f0; side = 0; slipped++; }
  const dt = frameTime(fo + 1) - frameTime(fo) || 1e-3, a0 = placeAt(fo, p.a, la), b0 = placeAt(fo, p.b, lb), a1 = placeAt(fo + 1, p.a, la), b1 = placeAt(fo + 1, p.b, lb);
  const endAt = f => placeAt(f, p.a, ends[side][0]).map((x, k) => (x + placeAt(f, p.b, ends[side][1])[k]) / 2), out = [0, 0, 0]; out[p.across] = side ? 1 : -1;
  // (and when that end has opened WIDE, where it is then: its mortar falls out as it widens, from PART to WIDE; one that
  // only slips, at once)
  let fw = fo;
  if (!slip) for (let f = fo; f < nf - 1; f++) {
    fw = f; const n = turn(f, nRest), A = placeAt(f, p.a, ends[side][0]), B = placeAt(f, p.b, ends[side][1]);
    if (Math.abs((A[0] - B[0]) * n[0] + (A[1] - B[1]) * n[1] + (A[2] - B[2]) * n[2]) > WIDE) break;
  }
  joints.push([r(frameTime(fo), 5), ...endAt(fo).map(x => r(x)), r((p.hi - p.lo) * (p.face[1] - p.face[0]), 6), ...a1.map((x, k) => r((x + b1[k] - a0[k] - b0[k]) / 2 / dt, 3)), ...turn(fo, out).map(x => r(x, 3)), r(frameTime(fw), 5), ...endAt(fw).map(x => r(x))]);
}
joints.sort((a, b) => a[0] - b[0]);
const out = { doc: 'tools/solids/wreck-joints.mjs: the wreck wall\'s mortar joints as they parted, from BONDS\' bake', source: { bytes: meta.bytes, frames: meta.frames, pieces: np, events: meta.events.length, tHit: +meta.tHit.toFixed(6) }, joints };
writeFileSync(`${root}web/src/solids/wreck-joints.json`, JSON.stringify(out));
const area = joints.reduce((a, j) => a + j[4], 0);
console.log(`${bake}: ${pairs.length} joints opened 1 mm, ${joints.length} parted ${PART * 1000} mm (${held} held, ${slipped} only slipped: out on the struck face); faces ${area.toFixed(3)} m^2; first ${joints[0]?.[0]} s, last ${joints.at(-1)?.[0]} s; hit ${meta.tHit}`);
