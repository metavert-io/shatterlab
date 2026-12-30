// The Gauntlet's three panes (lab.json's stations: annealed 4 mm, tempered 6 mm, laminated 3 + 0.76 PVB + 3 mm), each
// struck by the cannon's ball at its nominal speed, checked against measured physics:
//  - the crack front at soda-lime glass's terminal crack speed, 1,510 m/s (Schardin et al. 1954; 1,460-1,600 m/s in
//    Quinn, NIST SP 960-16e2, 2016, Table 5.1), no tip faster;
//  - the radial cracks: the frozen star numbers Vandenberghe, Vermorel and Villermaux's law (PRL 110, 174302, 2013:
//    n = 1.7 ((E h / Gamma)^2/3 V / c)^1/2, measured to 3 mm PMMA and 0.15 mm glass; applied here to 4 mm, an extrapolation),
//    those running on past twice the frozen radius 60-110 % of it;
//  - the Hertzian cone's angle as coneAngle gives (between Quinn's quasi-static 22.5-27.5 degrees and Knight, Swain and
//    Chaudhri's 50-60 at 250 m/s);
//  - tempered: at least 40 particles in the coarsest 50 x 50 mm square (EN 12150-1, 4-12 mm), the ten largest under 6,452 mm^2
//    of the pane (ANSI Z97.1-2015), the front at 1,466 m/s (Nielsen, Olesen and Stang 2009);
//  - laminated: the PVB (Elkilani et al. 2024: 28.3 MPa at a strain of 1.6) tears under a 0.51 kg ball at 55 m/s (770 J,
//    six times EN 356 P2A's 121 J that 6.8 mm laminate is rated to hold), and both plies crack;
//  - momentum: the pieces carry exactly what the ball lost (to 1e-9 of its momentum);
//  - the annealed pane's shards as rigid bodies (Rapier, glass-rigid), to 2.5 s: the momentum the launches put into the
//    world is what the pieces carry; they strike the floor, the stands and each other, snap where they strike hard, and
//    come to rest; the next target (the tempered pane) is struck while whole and passed through once the ball's hole is
//    there. (The tempered pane's rigid run takes minutes: its bake is checked by tools/glass/bake-tempered.mjs's meta.)
//   npm test   (or: node --import ./tools/register.mjs tools/scene-checks.mjs scenes/glass)
import { graph } from 'daedala';
import { readFileSync } from 'node:fs';
import { createRun, ballInOf, loadRapier } from '../../web/src/glass/run.js';
import { createLaminatedRun } from '../../web/src/glass/laminated.js';

const lab = JSON.parse(readFileSync(new URL('../../web/src/shared/lab.json', import.meta.url), 'utf8'));
const st = (id: string) => lab.stations.find((s: any) => s.id === id);
const keep = ({ params, detail }: any) => { detail.glass = params.r; return { P: [0, 0, 0] }; };

const RP = await loadRapier();

export default graph('glass', g => {
  const a = createRun(st('annealed'), lab, ballInOf(st('annealed'), lab), { kind: 'annealed', seed: 1 }); a.runTo(0.02);
  const t = createRun(st('tempered'), lab, ballInOf(st('tempered'), lab), { kind: 'tempered', seed: 1 }); t.runTo(0.02);
  const l = createLaminatedRun(st('laminated'), lab, ballInOf(st('laminated'), lab), { seed: 1 }); l.step(0.03);
  const A = a.checks(), T = t.checks(), L = l.checks();
  const na = g.generate('annealed', { code: keep, params: { r: { ...A.cracks, momentum: A.momentum.error, retention: A.retention } } });
  g.assert('crack_speed', na, { expect: ['within(detail.glass.frontSpeed, 1510, 30)', 'detail.glass.vMax <= 1510'], values: ['detail.glass.frontSpeed', 'detail.glass.vMax'] });
  g.assert('radial_count', na, { expect: ['within(detail.glass.N0, detail.glass.law, 1)', 'detail.glass.radialFar > 0.6 * detail.glass.law', 'detail.glass.radialFar < 1.1 * detail.glass.law'], values: ['detail.glass.N0', 'detail.glass.law', 'detail.glass.radialFar'] });
  g.assert('cone_angle', na, { expect: ['within(detail.glass.coneAngle, detail.glass.coneLaw, 0.01)', 'detail.glass.coneAngle > 22.5', 'detail.glass.coneAngle < 60'], values: ['detail.glass.coneAngle'] });
  g.assert('annealed_momentum', na, { expect: ['detail.glass.momentum < 1e-9', 'detail.glass.retention > 0.85', 'detail.glass.retention < 1'], values: ['detail.glass.momentum', 'detail.glass.retention'] });
  const nt = g.generate('tempered', { code: keep, params: { r: { ...T.fragments, momentum: T.momentum.error, retention: T.retention } } });
  g.assert('tempered_en12150', nt, { expect: ['detail.glass.en12150 >= 40'], values: ['detail.glass.en12150', 'detail.glass.delta'] });
  g.assert('tempered_z97', nt, { expect: ['detail.glass.z97Mass <= detail.glass.z97Limit'], values: ['detail.glass.z97Mass', 'detail.glass.z97Limit'] });
  g.assert('tempered_front', nt, { expect: ['within(detail.glass.frontSpeed, 1466, 1)'], values: ['detail.glass.frontSpeed'] });
  g.assert('tempered_momentum', nt, { expect: ['detail.glass.momentum < 1e-9'], values: ['detail.glass.momentum', 'detail.glass.retention'] });
  const nl = g.generate('laminated', { code: keep, params: { r: { torn: L.laminated.torn ? 1 : 0, through: L.laminated.through ? 1 : 0, plies: L.laminated.plies.length, front0: L.laminated.plies[0].frontSpeed, front1: L.laminated.plies[1].frontSpeed, momentum: L.momentum.error, retention: L.laminated.retention, maxSag: L.laminated.maxSag } } });
  g.assert('laminated_tears_at_55', nl, { expect: ['detail.glass.torn == 1', 'detail.glass.through == 1'], values: ['detail.glass.retention', 'detail.glass.maxSag'] });
  g.assert('laminated_plies_crack', nl, { expect: ['detail.glass.plies == 2', 'within(detail.glass.front0, 1510, 30)', 'within(detail.glass.front1, 1510, 30)'], values: ['detail.glass.front0', 'detail.glass.front1'] });
  g.assert('laminated_momentum', nl, { expect: ['detail.glass.momentum < 1e-6'], values: ['detail.glass.momentum'] });
  // the annealed pane's shards as rigid bodies
  const ar = createRun(st('annealed'), lab, ballInOf(st('annealed'), lab), { kind: 'annealed', seed: 1, rapier: RP }); ar.runTo(2.5, 0.01);
  const RS = ar.shards, launched = ar.launch.transferred, inj = RS.injected, free = RS.pieces.filter((p: any) => p.free && !Number.isFinite(p.died));
  const nextX = st('tempered').centre[0], beyond = RS.pieces.filter((p: any, i: number) => RS.bodyOf[i] && RS.bodyOf[i].translation().x > nextX + 0.01).length;
  const nr = g.generate('annealed_rigid', { code: keep, params: { r: {
    momentum: Math.hypot(...inj.map((x: number, k: number) => x + RS.skipped[k] - launched[k])) / Math.hypot(...launched),
    skippedShare: Math.hypot(...RS.skipped) / Math.hypot(...launched),
    hits: ar.events().filter((e: any) => e.kind === 'hit').length, splits: ar.events().filter((e: any) => e.kind === 'split').length,
    settledShare: free.filter((p: any) => p.settled).length / Math.max(free.length, 1), awake: RS.awake(), free: free.length,
    nextStruck: RS.gateHits.tempered ?? 0, beyondNext: beyond } } });
  g.assert('rigid_momentum', nr, { expect: ['detail.glass.momentum < 1e-5', 'detail.glass.skippedShare < 0.05'], values: ['detail.glass.momentum', 'detail.glass.skippedShare'] });
  g.assert('rigid_collisions', nr, { expect: ['detail.glass.hits > 100', 'detail.glass.splits > 0'], values: ['detail.glass.hits', 'detail.glass.splits'] });
  g.assert('rigid_at_rest', nr, { expect: ['detail.glass.settledShare > 0.8'], values: ['detail.glass.settledShare', 'detail.glass.awake', 'detail.glass.free'] });
  g.assert('rigid_next_target', nr, { expect: ['detail.glass.nextStruck >= 1', 'detail.glass.beyondNext >= 1'], values: ['detail.glass.nextStruck', 'detail.glass.beyondNext'] });
  g.output(na);
});
