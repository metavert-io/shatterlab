// BONDS' stations struck at the Gauntlet's places (lab.json), checked against measured physics:
//  - the brick wall (Daedala's bond network on Rapier, the bonds' measured stiffness, 5 us substeps), the ball at 40 m/s at
//    mid-height: masonry fails at its mortar, not its bricks, except the brick it strikes (bond strength 0.16 MPa against
//    the bricks' 6.31 MPa: Korswagen, Longo and Rots 2020, Engineering Structures 211:110365, Table 1; TU Delft 2019 material
//    report, Table 16): joints break more than brick bonds, and the bricks that break are the ones the ball struck (within
//    30 cm of the impact: the rest stay whole); no energy is made (the pieces' kinetic energy is less than what the ball
//    lost);
//  - the steel panel (0.8 mm DC04 held round its edge) dented at 20 m/s, against Shi et al.'s dent-energy relation;
//  - the sheet (Daedala's thin shell, 1 mm 5754-H111, 20 mm triangles here), the ball at the station's nominal speed: the
//    plastic work, the elastic energy left and the kinetic energy (the ball's and the sheet's) never exceed the ball's
//    before; the ball loses speed;
//    the sheet keeps a dent (plastic, not elastic: it stays after the ball has gone).
// (The masonry shear wall, the rebar, the can, the dent and the tears are Daedala's own tests: test/unit/bonds.test.js,
// rebar.test.js, shell.test.js, cloth-tear.test.js.)
//   npm test   (or: node --import ./tools/register.mjs tools/scene-checks.mjs scenes/bonds)
import { graph } from 'daedala';
import { readFileSync } from 'node:fs';
import { createWallSim } from '../../web/src/bonds/wall-sim.js';
import { createSheetSim } from '../../web/src/bonds/sheet-build.js';

const lab = JSON.parse(readFileSync(new URL('../../web/src/shared/lab.json', import.meta.url), 'utf8'));
const st = (id: string) => lab.stations.find((s: any) => s.id === id);
const keep = ({ params, detail }: any) => { detail.bonds = params.r; return { P: [0, 0, 0] }; };
const m = await import('@dimforge/rapier3d-simd-compat'), R: any = (m as any).default ?? m; await R.init();

function wall() {
  const s = st('wall'), y = 0.42, ballIn = { t: 0, p: [s.window.entry, y, s.impact[2]], v: [40, 0, 0] };
  const sim = createWallSim(R, s, { ballIn, ball: lab.ball, dt: 5e-6, impact: [s.centre[0] - 0.05, y, s.impact[2]] });
  const ke0 = 0.5 * lab.ball.mass * 40 * 40;
  let far = 0;
  for (let k = 0; k < 6000; k++) { sim.step(); for (const e of sim.net.events) if (e.kind === 'brick' && Math.hypot(e.at[1] + sim.origin[1] - y, e.at[2] + sim.origin[2] - s.impact[2]) > 0.3) far++; }   // (the sim's own frame: about sim.origin)
  const c = sim.net.counts, tot = sim.totals(), joints = (c.bed ?? 0) + (c.head ?? 0) + (c.footing ?? 0);
  const r = { far, joints, brick: c.brick ?? 0, ballLost: ke0 - tot.ballKE, pieces: tot.piecesKE };
  sim.free();
  return r;
}
function sheet() {
  const s = st('sheet'), v = s.nominal.speedIn, r0 = lab.ball.diameter / 2;
  const sim = createSheetSim(s, { ballIn: { p: [s.centre[0] - r0 - 0.004, s.impact[1], s.impact[2]], v: [v, 0, 0] }, ball: lab.ball, edge: 0.02 });
  const sh = sim.shell, ke0 = 0.5 * lab.ball.mass * v * v;
  for (let t = 0; t < 0.02; t += 1e-4) sh.step(1e-4);
  const e = sh.energy(), B = sh.spheres[0], keB = 0.5 * lab.ball.mass * (B.velocity[0] ** 2 + B.velocity[1] ** 2 + B.velocity[2] ** 2);
  let dent = 0; for (let i = 0; i < sh.count(); i++) dent = Math.max(dent, Math.abs(sh.P[i * 3] - s.centre[0]));
  // (energy().kinetic is the ball's and the sheet's together)
  return { ke0, plastic: e.plastic, ballAfter: keB, kinetic: e.kinetic, elastic: e.elastic, total: e.plastic + e.elastic + e.kinetic, dent, vOut: B.velocity[0], vIn: v, torn: sh.torn };
}

// the steel panel (0.8 mm DC04 held round its edge, 12 mm triangles) dented by the ball at 20 m/s: the dent stays (plastic
// work), its depth against Shi et al.'s relation from that plastic work (Thin-Walled Structures; w0 = sqrt(4 E_p / (pi
// sigma_y t)); Daedala's own test finds the shell 0.67 of it on a finer mesh), and no energy is made
function steel() {
  const s = st('sheet'), v = 20, r0 = lab.ball.diameter / 2;
  const sim = createSheetSim(s, { ballIn: { p: [s.centre[0] - r0 - 0.004, s.centre[1], s.centre[2]], v: [v, 0, 0] }, ball: lab.ball, edge: 0.012, material: 'steel' });
  const sh = sim.shell, ke0 = 0.5 * lab.ball.mass * v * v;
  for (let t = 0; t < 0.02; t += 1e-4) sh.step(1e-4);
  const e = sh.energy(), M = sim.material;
  let dent = 0; for (let i = 0; i < sh.count(); i++) dent = Math.max(dent, Math.abs(sh.P[i * 3] - s.centre[0]));
  const shi = Math.sqrt(4 * e.plastic / (Math.PI * M.yield * M.thickness));
  return { ke0, plastic: e.plastic, total: e.plastic + e.elastic + e.kinetic, dent, shi, ratio: dent / shi, torn: sh.torn };
}

export default graph('bonds', g => {
  const w = g.generate('wall', { code: keep, params: { r: wall() } });
  g.assert('mortar_before_brick', w, { expect: ['detail.bonds.far == 0', 'detail.bonds.joints > detail.bonds.brick', 'detail.bonds.joints >= 5'], values: ['detail.bonds'] });
  g.assert('wall_energy', w, { expect: ['detail.bonds.pieces < detail.bonds.ballLost'], values: ['detail.bonds.pieces', 'detail.bonds.ballLost'] });
  const s = g.generate('sheet', { code: keep, params: { r: sheet() } });
  g.assert('sheet_energy', s, { expect: ['detail.bonds.total <= detail.bonds.ke0 * 1.01', 'detail.bonds.vOut < detail.bonds.vIn'], values: ['detail.bonds.total', 'detail.bonds.ke0', 'detail.bonds.vOut'] });
  const sp = g.generate('steel', { code: keep, params: { r: steel() } });
  g.assert('steel_dent', sp, { expect: ['detail.bonds.plastic > 0.5 * detail.bonds.ke0', 'detail.bonds.torn == 0', 'detail.bonds.ratio > 0.5', 'detail.bonds.ratio < 1.5', 'detail.bonds.total <= detail.bonds.ke0 * 1.01'], values: ['detail.bonds.dent', 'detail.bonds.shi', 'detail.bonds.plastic'] });
  g.assert('sheet_dented', s, { expect: ['detail.bonds.plastic > 0', 'detail.bonds.dent > 0.002'], values: ['detail.bonds.plastic', 'detail.bonds.dent', 'detail.bonds.torn'] });
});
