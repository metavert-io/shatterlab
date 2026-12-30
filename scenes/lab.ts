// The lab's layout, as data: the studio, the air cannon, the steel rail, and the Gauntlet's stations in order along +x,
// each with its target, its stand and clamps, the window the ball crosses it in, the shot the director films it from and
// where its baked data lives. This file is the source; tools/stage/write-lab.mjs writes it to web/src/shared/lab.json for
// the page and for every role's bake (read it, don't hardcode), and scenes/stage/lab-check.ts checks that the two agree.
//
// Frame: metres, y up, the lab floor y = 0, the Gauntlet's line along +x in the plane z = 0, the cannon's muzzle at x = 0.
// The camera side is +z; the backdrop is behind the line, at -z.
//
// Where the stations stand. The ball is real: it flies from the muzzle under gravity and air drag and slows through each
// target by what the solvers report. So the clamps are set where the ball will be, as a lab would align its targets to a
// trajectory measured on a test shot. `npm run gauntlet -- --align` does it station by station: before each station is
// baked, the ball the stations before it really gave back is flown to that station's centre plane and the station is put
// where it crosses (scenes/stage/align.json: each station's impact point, y and z). A station not aligned yet stands on the
// nominal path: a ball keeping RETENTION of its speed through each target, values chosen, not measured (rough guesses
// ordered by how much each target takes: thin glass little, a brick much), only to put the clamps near the path.
//
// Free flight (between the stations' windows): gravity 9.81 m/s^2 and drag F = 1/2 rho Cd A v^2 with rho = 1.204 kg/m^3
// (air at 20 C), Cd = 0.47 (a smooth sphere below the drag crisis: Re = rho v d / mu = 2.0e5 at 60 m/s, under the
// ~3e5 where Cd falls; White, Fluid Mechanics, fig. 7.16; Hoerner, Fluid-Dynamic Drag, 3-8). The ball: a 50 mm steel
// ball, 7,850 kg/m^3: 0.514 kg.
import { readFileSync, existsSync } from 'node:fs';

export type V3 = [number, number, number];

export const BALL = { kind: 'sphere', diameter: 0.05, density: 7850, material: 'steel', E: 200e9, nu: 0.29, get mass() { return this.density * Math.PI / 6 * this.diameter ** 3; } };
export const AIR = { rho: 1.204, cd: 0.47, g: 9.81 };

// the cannon: muzzle at x = 0; the barrel runs back along -x; aimed up by ELEVATION degrees so the path arcs over the line
export const MUZZLE: V3 = [0, 1.25, 0];
export const ELEVATION_DEG = 1.6;
export const GAUNTLET_SPEED = 60;     // m/s at the muzzle for the Gauntlet's run (the contract's 20-60 m/s, at its top)
export const SPEED_RANGE: [number, number] = [10, 60];

// The stations, in the order the ball meets them. size: the suggested target, [along x (the ball's way through), height
// (y), width (z)] in metres; a solver may change it within the station's window and says so in its README (the page
// reads the module's own bounds). role: the family of targets it belongs to (STAGE is the lab itself); until its module has its data, STAGE's placeholder (Daedala's fracture
// + rigid) stands in. retention: see above.
type StationDef = { single?: { speed: number, y: number, source: string }, id: string, role: 'GLASS' | 'SOLIDS' | 'BONDS', material: string, label: string, target: string, size: V3, stand: string, gap: number, window?: number, retention: number, tier?: 1 | 2, note?: string };
export const STATIONS: StationDef[] = [
  { id: 'annealed', role: 'GLASS', material: 'annealed glass', label: 'Annealed glass', target: 'pane', size: [0.004, 0.5, 0.5], stand: 'frame', gap: 1.2, retention: 0.95, note: 'soda-lime float glass, 4 mm' },
  { id: 'tempered', role: 'GLASS', material: 'tempered glass', label: 'Tempered glass', target: 'pane', size: [0.006, 0.5, 0.5], stand: 'frame', gap: 1.0, retention: 0.9, note: 'fully tempered soda-lime, 6 mm' },
  { id: 'laminated', role: 'GLASS', material: 'laminated glass', label: 'Laminated glass', target: 'pane', size: [0.00676, 0.5, 0.5], stand: 'frame', gap: 1.0, retention: 0.85, note: '3 mm + 0.76 mm PVB + 3 mm annealed' },
  { id: 'plate', role: 'SOLIDS', material: 'ceramic', label: 'Ceramic plate', target: 'plate', size: [0.025, 0.27, 0.27], stand: 'post', gap: 0.9, retention: 0.85, note: 'a glazed stoneware dinner plate on edge, 270 mm, its face to the ball' },
  { id: 'ice', role: 'SOLIDS', material: 'ice', label: 'Ice slab', target: 'block', size: [0.03, 0.22, 0.22], stand: 'table', gap: 0.9, retention: 0.8, note: 'clear ice, a 30 mm slab standing on edge on a small table' },
  { id: 'wood-side', role: 'SOLIDS', material: 'wood', label: 'Wood plank, side-on', target: 'plank', size: [0.019, 0.6, 0.14], stand: 'beam', gap: 0.9, retention: 0.8, note: 'a pine board on end, held top and bottom, struck on its face across the grain (bending: greenstick, splinters)' },
  { id: 'wood-end', role: 'SOLIDS', material: 'wood', label: 'Wood plank, end-on', target: 'plank', size: [0.2, 0.09, 0.019], stand: 'vise', gap: 0.9, window: 0.28, retention: 0.75, note: 'a pine board lying along the line, struck on its end grain (it splits along the grain), its far end in a vise' },
  { id: 'sheet', role: 'BONDS', material: 'sheet metal', label: 'Sheet metal', target: 'sheet', size: [0.001, 0.5, 0.5], stand: 'frame', gap: 0.9, retention: 0.8, tier: 2, note: 'a 1 mm aluminium sheet clamped at its corners', single: { speed: 40, y: 1.15, source: 'chosen: BONDS\'s meta.json has the sheet only at a chain speed; 40 m/s as the wall\'s own shot' } },
  { id: 'brick', role: 'SOLIDS', material: 'clay brick', label: 'Clay brick', target: 'block', size: [0.1025, 0.065, 0.215], stand: 'table', gap: 0.8, retention: 0.7, note: 'a standard fired-clay brick, 215 x 102.5 x 65 mm, its stretcher face to the ball', single: { speed: 15, y: 0.9, source: 'SOLIDS (tools/solids/targets.mjs shotSpeed)' } },
  { id: 'concrete', role: 'SOLIDS', material: 'concrete', label: 'Concrete paver', target: 'block', size: [0.03, 0.25, 0.25], stand: 'table', gap: 0.8, retention: 0.6, note: 'a 30 mm concrete paver standing on edge on a small table', single: { speed: 35, y: 0.95, source: 'SOLIDS (tools/solids/targets.mjs shotSpeed)' } },
  { id: 'wall', role: 'BONDS', material: 'brick wall', label: 'Brick wall', target: 'wall', size: [0.1025, 1.0, 1.2], stand: 'floor', gap: 0.9, window: 0.3, retention: 0, tier: 2, note: 'a single-leaf wall of clay bricks in mortar on the floor', single: { speed: 60, y: 0.42, source: 'BONDS (wall-60: the struck bricks burst out of the back, the rest stands)' } },
];

// The set pieces: BONDS's stations that are not on the line (they play as shots of their own, after the single shots):
// the Press (a can crushed, a steel panel creased), the racking test (a wall pushed sideways by a ram: the stepped crack),
// a concrete beam struck by a drop weight, three sheets torn by the ball (paper, cardboard, cotton) and the finale's
// wrecking ball through a free-standing wall. Their places and sizes are BONDS's (2026-12-17): `centre` as each module
// reads it (the press bed's top, the floor under a wall's middle, a beam's or a sheet's middle). The press bay, the
// racking test, the beam and the tears stand beside the cannon (x < -3); the wreck past the line's end, its ball swinging
// in from behind (-z) and its bricks coming down toward the camera side.
export const SETS: any[] = [
  { id: 'press-can', material: 'aluminium can', label: 'The Press: an aluminium can', data: 'can', centre: [-4.3, 0.86, -1.1], set: { kind: 'press', bed: 0.24, height: 0.115, platenFrom: 0.115, travel: 0.06, speed: 0.01, opening: 0.36 }, note: 'a 3104-H19 can, 66 x 115 mm, crushed 60 mm: diamond folds from 1,066 N' },
  // (GLASS's bottle of water in its burst test, whose test frame GLASS's module draws: a 1.6 m table with a drip tray, a
  // test frame, a sealing head on the crosshead; centre = the table's top, where the bottle stands: tools/glass/bake-bottle.mjs
  // --at x,0,z, the table 0.75 m high; in front of the cannon, clear of its cart, of the cables and of the beam's camera)
  { id: 'bottle', role: 'GLASS', material: 'soda-lime glass', label: 'The burst test: a bottle of water', data: 'bottle', centre: [-2.9, 0.75, 3.6], set: { kind: 'bottle', size: [1.6, 0.4, 1.6], own: true }, note: 'a bottle full of water hung by its neck, more water pumped in at 1 MPa a second until the wall bursts at its hoop stress, at 3.8 MPa' },
  { id: 'press-panel', material: 'steel sheet', label: 'The Press: a steel panel', data: 'press-panel', centre: [-5.5, 0.86, -1.1], set: { kind: 'press', bed: 0.26, height: 0.2, platenFrom: 0.2, travel: 0.04, speed: 0.01, opening: 0.42 }, note: 'a 0.8 mm DC04 plate, 150 x 200 mm, on edge in both jaws: buckling at 848 N, creasing' },
  { id: 'racking', material: 'brick wall', label: 'Racking: a wall pushed sideways', data: 'racking', centre: [-7.9, 0, -1.3], set: { kind: 'racking', size: [1.54, 1.32, 0.1], overall: 1.62, ram: 'left' }, note: 'a 1.54 x 1.32 m clay brick wall between steel beams, the top pushed 30 mm: the stepped crack' },
  { id: 'beam', material: 'concrete', label: 'A reinforced concrete beam', data: 'beam', centre: [-4.9, 0.42, 1.35], set: { kind: 'beam', size: [1.0, 0.12, 0.12] }, note: 'a 1 m beam, 120 x 120 mm, two 12 mm bars, struck at mid-span by a 20 kg weight at 8 m/s' },
  { id: 'tear-paper', material: 'paper', label: 'Tearing: paper', data: 'tear-paper', centre: [-6.9, 0.9, 0.55], set: { kind: 'tear', size: 0.4 }, note: 'an 80 g/m2 sheet, 0.4 m, struck by the ball at 20 m/s' },
  { id: 'tear-cardboard', material: 'cardboard', label: 'Tearing: cardboard', data: 'tear-cardboard', centre: [-6.9, 0.9, 1.25], set: { kind: 'tear', size: 0.4 }, note: 'test liner board, 0.4 m, struck by the ball at 20 m/s' },
  { id: 'tear-fabric', material: 'cotton', label: 'Tearing: cotton', data: 'tear-fabric', centre: [-6.9, 0.9, 1.95], set: { kind: 'tear', size: 0.4 }, note: 'a cotton plain weave, 0.4 m, struck by the ball at 20 m/s' },
  // (the closing wide shot: the 5 m/s run, where most of the wall comes down; BONDS's 3.5 m/s run is data `wreck`)
  { id: 'wreck', material: 'brick wall', label: 'The wrecking ball', data: 'wreck-5', centre: [13.2, 0, 0.7], set: { kind: 'wreck', size: [2.2, 1.5, 0.1], pivot: [13.2, 4.72, 0.44], line: 4.0, ball: 0.21, mass: 300, swing: 5 }, note: 'a free-standing clay brick wall, 2.2 x 1.5 m, struck at mid-height by a 300 kg ball on a 4 m line at 5 m/s' },
];

// the stations' impact points from the last aligned chain run (npm run gauntlet -- --align), when there is one
export const ALIGN_FILE = new URL('./stage/align.json', import.meta.url);
export const readAlign = (): Record<string, [number, number]> => (existsSync(ALIGN_FILE) ? JSON.parse(readFileSync(ALIGN_FILE, 'utf8')).impact ?? {} : {});

// ---- free flight: the ball from p, v for as long as `until(p)` is false (RK4, 0.1 ms steps); returns the state there.
// drag: 1 with air, 0 in a vacuum (for the checks)
export function fly(p0: V3, v0: V3, until: (p: V3, v: V3) => boolean, dt = 1e-4, tMax = 3, drag = 1) {
  const k = drag * 0.5 * AIR.rho * AIR.cd * Math.PI * (BALL.diameter / 2) ** 2 / BALL.mass;
  const acc = (v: V3): V3 => { const s = Math.hypot(v[0], v[1], v[2]); return [-k * s * v[0], -AIR.g - k * s * v[1], -k * s * v[2]]; };
  let p: V3 = [...p0], v: V3 = [...v0], t = 0;
  const path: V3[] = [[...p]];
  while (!until(p, v) && t < tMax) {
    const a1 = acc(v), v1 = v;
    const v2: V3 = [v[0] + a1[0] * dt / 2, v[1] + a1[1] * dt / 2, v[2] + a1[2] * dt / 2], a2 = acc(v2);
    const v3: V3 = [v[0] + a2[0] * dt / 2, v[1] + a2[1] * dt / 2, v[2] + a2[2] * dt / 2], a3 = acc(v3);
    const v4: V3 = [v[0] + a3[0] * dt, v[1] + a3[1] * dt, v[2] + a3[2] * dt], a4 = acc(v4);
    p = [0, 1, 2].map(c => p[c] + dt / 6 * (v1[c] + 2 * v2[c] + 2 * v3[c] + v4[c])) as V3;
    v = [0, 1, 2].map(c => v[c] + dt / 6 * (a1[c] + 2 * a2[c] + 2 * a3[c] + a4[c])) as V3;
    t += dt;
    if (path.length < 4000 && Math.round(t / dt) % 20 === 0) path.push([...p]);
  }
  return { p, v, t, path };
}

const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
const r4v = (a: number[]) => a.map(r4) as V3;

// ---- the layout: the stations placed along the path, with their windows, stands and shots
export function buildLab(align: Record<string, [number, number]> = readAlign()) {
  const el = ELEVATION_DEG * Math.PI / 180, speed = GAUNTLET_SPEED;
  let p: V3 = [...MUZZLE], v: V3 = [speed * Math.cos(el), speed * Math.sin(el), 0], t = 0, x = 0;
  const stations: any[] = [], path: V3[] = [];
  STATIONS.forEach((s, i) => {
    x += s.gap;
    const half = s.window ?? 0.3;
    // to the station's centre plane (where its target is), through free flight; the target's centre is put there
    const f = fly(p, v, q => q[0] >= x);
    path.push(...f.path);
    // the nominal impact point (where the path crosses the station's centre plane) is the target's centre, except for what
    // stands on the floor (the wall), whose base is the floor
    // a single shot (the cannon fired again at this target alone, at its own speed) stands where it is best seen; the run's
    // stations where the run's ball crosses them
    const al = align[s.id], impact = s.single ? r4v([x, s.single.y, 0]) : r4v([x, al ? al[0] : f.p[1], al ? al[1] : f.p[2]]);
    const centre = s.stand === 'floor' ? r4v([x, s.size[1] / 2, impact[2]]) : impact;
    const tCentre = t + f.t, vIn = s.single ? s.single.speed : Math.hypot(...f.v);
    const ret = s.retention;
    // the ball leaves at the centre's speed times retention, its direction kept (for placing the next station only)
    const vOut: V3 = [f.v[0] * ret, f.v[1] * ret, f.v[2] * ret];
    const sx = s.size[0], sy = s.size[1], sz = s.size[2];
    // the target's bounds about the centre; a block, brick or slab stands on its table, a pane or plank is held
    const lo: V3 = [-sx / 2, -sy / 2, -sz / 2], hi: V3 = [sx / 2, sy / 2, sz / 2];
    if (s.id === 'wood-end') { lo[0] = -0.015; hi[0] = sx - 0.015; }   // its struck end just past the centre plane
    const base = r4(centre[1] + lo[1]);
    const stand = standOf(s, centre, lo, hi);
    stations.push({
      id: s.id, order: i + 1, role: s.role, tier: s.tier ?? 1, material: s.material, label: s.label, note: s.note ?? '',
      module: `${s.role.toLowerCase()}/${s.id}`, data: `data/${s.role.toLowerCase()}/${s.id}/`,
      centre, impact, target: { kind: s.target, size: s.size, min: r4v(lo), max: r4v(hi), base },
      window: { entry: r4(x - half), exit: r4(x + half) },
      stand,
      nominal: { t: r4(tCentre), speedIn: r4(vIn), retention: ret, aligned: !!al },
      ...(s.single ? { single: s.single } : {}),
      shot: shotOf(s, centre),
    });
    // (the nominal path goes on from where an aligned station put the ball)
    if (!s.single) { p = al ? [x, al[0], al[1]] : f.p; v = vOut; t = tCentre; }
  });
  const lastX = stations[stations.length - 1].centre[0];
  for (const x of SETS) stations.push({
    id: x.id, order: stations.length + 1, role: x.role ?? 'BONDS', tier: 2, material: x.material, label: x.label, note: x.note,
    module: `${(x.role ?? 'BONDS').toLowerCase()}/index`, data: `data/${(x.role ?? 'BONDS').toLowerCase()}/${x.data}/`, centre: x.centre, impact: x.centre, set: x.set,
    target: { kind: x.set.kind, size: x.set.size ?? [x.set.bed ?? 0.3, x.set.height ?? 0.3, x.set.bed ?? 0.3], min: [-0.2, -0.2, -0.2], max: [0.2, 0.2, 0.2], base: x.centre[1] },
    stand: { kind: 'set', clamps: [] }, window: { entry: x.centre[0] - 0.3, exit: x.centre[0] + 0.3 },
    nominal: { t: 0, speedIn: 0, retention: 0 }, shot: setShot(x),
  });
  return {
    version: 1,
    units: 'metres, seconds, kilograms; y up, the lab floor y = 0; the Gauntlet line along +x in the plane z = 0; the camera side +z',
    ball: { kind: BALL.kind, diameter: BALL.diameter, mass: r4(BALL.mass), density: BALL.density, material: BALL.material, E: BALL.E, nu: BALL.nu },
    air: AIR,
    cannon: {
      muzzle: MUZZLE, elevationDeg: ELEVATION_DEG, aim: r4v([Math.cos(el), Math.sin(el), 0]), bore: 0.051, barrelLength: 1.7,
      gauntletSpeed: speed, speedRange: SPEED_RANGE,
      doc: 'An air cannon: a pressure tank behind a 1.7 m smooth-bore barrel. The ball leaves the muzzle at cannon.muzzle along cannon.aim at the chosen speed.',
    },
    studio: {
      floor: { y: 0, min: [-11, 0, -4.2], max: [lastX + 7.5, 0, 10], finish: 'polished concrete' },
      backdrop: { z: -3.4, height: 5.2, cove: 1.2, min: -10.5, max: lastX + 6.5, grid: { minor: 0.1, major: 0.5, numbered: 1.0 } },
      rail: { y: 0, z: 0, from: -2.6, to: r4(lastX + 0.8), width: 0.16, height: 0.1 },
      ceiling: 6.5,
    },
    stations,
    contract: CONTRACT,
    path: path.filter((_, i) => i % 4 === 0).map(r4v),
  };
}

// a station's stand and the places its target is held (clamps: boxes the solver treats as fixed: what a jaw grips)
function standOf(s: StationDef, c: V3, lo: V3, hi: V3) {
  const at = (dx: number, dy: number, dz: number): V3 => r4v([c[0] + dx, c[1] + dy, c[2] + dz]);
  const jaw = 0.05;
  switch (s.stand) {
    case 'frame':   // two uprights either side, a clamp at each corner of the pane
      return { kind: 'frame', uprights: [at(0, 0, lo[2] - 0.04), at(0, 0, hi[2] + 0.04)], top: r4(c[1] + hi[1] + 0.05),
        clamps: [[lo[1], lo[2]], [lo[1], hi[2]], [hi[1], lo[2]], [hi[1], hi[2]]].map(([y, z]) => ({ centre: at(0, y - Math.sign(y) * jaw / 2 + Math.sign(y) * 0.01, z - Math.sign(z) * jaw / 2 + Math.sign(z) * 0.01), size: [0.03, jaw, jaw] })) };
    case 'post':    // one post under it, a jaw at the bottom rim
      return { kind: 'post', top: r4(c[1] + lo[1] + 0.02), clamps: [{ centre: at(0, lo[1] + 0.015, 0), size: [0.04, 0.03, 0.06] }] };
    case 'beam':    // a frame holding the board's two ends (three-point bending when it is struck in the middle)
      return { kind: 'beam', uprights: [at(0, 0, lo[2] - 0.05), at(0, 0, hi[2] + 0.05)], top: r4(c[1] + hi[1] + 0.06),
        clamps: [{ centre: at(0, lo[1] + 0.03, 0), size: [0.05, 0.06, hi[2] - lo[2] + 0.02] }, { centre: at(0, hi[1] - 0.03, 0), size: [0.05, 0.06, hi[2] - lo[2] + 0.02] }] };
    case 'table':   // a small steel table; the target stands on it, unclamped
      return { kind: 'table', top: r4(c[1] + lo[1]), size: [0.3, 0.3], clamps: [] };
    case 'vise':    // a post with a vise gripping the plank's far end
      return { kind: 'vise', top: r4(c[1] + lo[1]), clamps: [{ centre: at(hi[0] - 0.04, 0, 0), size: [0.08, hi[1] - lo[1] + 0.02, hi[2] - lo[2] + 0.03] }] };
    case 'floor':   // on the floor (the wall's footing)
      return { kind: 'floor', top: 0, clamps: [] };
  }
  throw new Error(`stand ${s.stand}?`);
}

// a set piece's shot: from the camera side, framed on what moves
function setShot(x: any) {
  const k = x.set.kind, c = x.centre;
  if (k === 'press') return { look: r4v([c[0], c[1] + x.set.height * 0.6, c[2]]), distance: 0.75, azimuth: 18, elevation: 6, fov: 30 };
  if (k === 'racking') return { look: r4v([c[0] + 0.05, 0.75, c[2]]), distance: 3.3, azimuth: -24, elevation: 7, fov: 38 };   // from the ram's end, the light raking from the far one
  if (k === 'bottle') return { look: r4v([c[0], c[1] + 0.16, c[2]]), distance: 1.05, azimuth: 0, elevation: 6, fov: 34 };   // square on, between the press's front columns
  if (k === 'beam') return { look: r4v([c[0], c[1] + 0.08, c[2]]), distance: 1.6, azimuth: 16, elevation: 10, fov: 32 };
  if (k === 'tear') return { look: r4v([c[0] + 0.02, c[1], c[2]]), distance: 1.1, azimuth: -58, elevation: 4, fov: 30 };
  return { look: r4v([c[0], 0.8, c[2]]), distance: 4.6, azimuth: 14, elevation: 6, fov: 46 };   // the wreck: wide, low, in front
}

// the director's default shot for a station (a module or the page may override it): from the camera side, a little ahead
function shotOf(s: StationDef, c: V3) {
  const big = Math.max(s.size[1], s.size[2]);
  return { look: r4v([c[0] + 0.05, c[1], 0]), distance: r4(Math.max(0.9, big * 2.6)), azimuth: s.target === 'pane' || s.target === 'sheet' ? 38 : 28, elevation: 9, fov: 32 };
}

// The page-module contract, as the page calls it. Repeated in README.md.
export const CONTRACT = {
  module: 'web/src/<role>/index.js exporting `stations`: a list of { ids: [station ids], solver: "the caption\'s solver line", create(ctx, params) -> instance } (the page finds it with import.meta.glob; a station without one, or whose data is missing, gets STAGE\'s placeholder)',
  ctx: '{ THREE, TSL, scene, renderer, camera, station (this station\'s lab.json entry), lab (all of lab.json), mode: "baked" | "live", dataUrl: the station\'s data folder, shot: "gauntlet" or a live shot name, quality: "film" | "live" }',
  params: 'live: { projectile: { kind, diameter, mass, material }, ballIn: { t: 0, p: [x,y,z], v: [x,y,z] } at the window\'s entry plane, material?: the chosen material for a station that offers several }; baked: {}',
  instance: {
    group: 'a THREE.Object3D in world coordinates (STAGE adds it to the scene)',
    duration: 'baked: seconds of sim time the run covers, from the ball at the entry plane (t = 0)',
    fps: 'baked: the simulated frames kept per second (>= 1,000 for impacts)',
    'pose(t)': 'baked: show sim time t (s since the ball crossed the entry plane); any t, either way; t < 0: intact; t > duration: as at duration',
    'step(dt)': 'live: advance the run by dt sim seconds (STAGE calls it with small steps as its clock allows)',
    'ball(t)': 'the ball as the solver has it: { p, v } (world), t as in pose; null once the solver has handed it back',
    ballOut: '{ t, p, v } when the ball crosses the exit plane (from the solver: momentum conserved), or { stopped: true, t, p, v } if it stays, or comes back',
    'events(t0, t1)': '[{ t, kind: "crack" | "break" | "shatter" | "hit" | "split" | "tear" | "dent", p: [x,y,z], speed (m/s), energy (J), mass (kg), size (m), count?, material }] for sound and dust',
    'warm(renderer, camera)': 'compile every material it will ever show (STAGE awaits it under the loading bar); never toggle a light or a mesh\'s castShadow at runtime',
    'stats()': '{ ms: cost of the last pose/step, pieces, particles, triangles }',
    'dispose()': 'free everything',
  },
  bake: 'tools/<role>/bake-<shot>.mjs writes web/public/data/<role>/<station>/: meta.json { station, solver, material, fps, frames, duration, ballIn, ballOut, events (or events.json), bytes, checks } + its own binaries; it reads the ball\'s state at the entry plane from web/public/data/gauntlet/ball-in/<station>.json (written by npm run gauntlet) or, missing, from this file\'s nominal speedIn along cannon.aim',
};
