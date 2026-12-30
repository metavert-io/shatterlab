// SOLIDS' baked stations checked (web/public/data/solids/<station>/meta.json, written by tools/solids/bake-*.mjs; a station
// not baked yet is left out and counted):
// - momentum: what the ball lost along the line of fire is what the target and its supports took (the solver's grid
//   conserves it; the colliders count what they give), within 1% of the ball's loss;
// - energy: the target's kinetic energy at the hand-off is no more than the ball lost (the rest went into breaking it,
//   heat in the crushed zone and the supports);
// - the film's rate: at least 1,000 simulated frames a second over the impact, and the hand-off after the ball
//   has left or stopped;
// - brittle against ductile, from the constants alone: the porcelain, the ice and the concrete break (in pieces, or holed:
//   the plate at the Gauntlet's 43 m/s loses a plug and the crushed ring round it, and does not shatter), the wet clay
//   brick holds together as one dented piece (or nearly: what it sheds is a few percent of it);
// - the pieces' motion as the page shows it (tools/solids/motion-check.mjs, with the player's own xf.js) at 60 fps from
//   1/1000 to real time, across the first crack, the hand-off and each piece coming to rest: no piece jumps further than
//   its own speed and spin allow between displayed frames, every centre stays on the straight line between its kept
//   frames, and a piece at rest moves under 0.1 mm a displayed frame;
// - the dust chips (tools/solids/dust-check.mjs): at no moment of the run more than 3,000 drawn at once over all the SOLIDS
//   stations together (each at its time in the chain), so no shot has more in view; and each chip its own: turned every way
//   (wood: along the grain), not one shape turned one way (a ring of identical beads round the ice's hole); and all of the
//   crushed material flies on as chips (format 4 took only what had eroded, and the rest of the crushed regions vanished
//   when they were hidden: the ice's 0.7 kg, leaving its eroded rim as a ring); and no chip over one grid cell, the
//   bake's own rule;
// - the cracks drawn as they come: every bake says when its crack reached each vertex of its fracture faces (mesh_arrive,
//   from its own damage field), none left unreached, and the target is drawn whole no later than the stored frame its
//   first fracture face is reached in (a bake that drew it whole until a crack had opened 0.1 mm showed the ice's whole
//   pattern at once, 0.18 ms after its cracks began);
// - what holds them up (tools/solids/hold-check.mjs, against the stands as PROPS draws them, the rail and the floor): no
//   piece, ball or chip passes through any of them, and what a clamp grips stays where it is gripped (the oak board sank
//   through its vise's block to the floor once its clamp let it go).
//   npm test   (or: node --import ./tools/register.mjs tools/scene-checks.mjs scenes/solids)
import { graph } from 'daedala';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadDir, checkMotion } from '../../tools/solids/motion-check.mjs';
import { checkDust, DUST_LIMIT } from '../../tools/solids/dust-check.mjs';
import { checkHold, HOLD_TOL } from '../../tools/solids/hold-check.mjs';

const IDS = ['plate', 'ice', 'wood-side', 'wood-end', 'brick', 'concrete'];

export const solidsCode = ({ params: p, detail }: any) => {
  const out: any = { baked: 0, missing: 0, momentumWorst: 0, energyOver: 0, slowFps: 0, brittleWhole: 0, clayPieces: 0, clayShed: 0, jumps: 0, offPath: 0, restSteps: 0, motionWorst: '', dustLost: 0, dustLostAt: '', arriveMissing: 0, arriveUnreached: 0, wholeLate: 0, arriveAt: '', through: 0, ballInto: 0, chipsThrough: 0, grippedMoved: 0, holdAt: '' };
  for (const id of IDS) {
    const m = p.metas[id];
    if (!m) { out.missing++; continue; }
    out.baked++;
    const lost = m.momentum.ballLost[0], took = m.momentum.targetGained[0] - m.momentum.supports[0];
    out.momentumWorst = Math.max(out.momentumWorst, Math.abs(took - lost) / Math.max(Math.abs(lost), 1e-9));
    if (m.energy.targetKinetic > m.energy.ballLost) out.energyOver++;
    if (m.fps < 1000) out.slowFps++;
    const solid = m.solidPieces ?? m.pieces, mass = m.pieceMass.slice(0, solid), total = mass.reduce((a: number, b: number) => a + b, 0);
    // (broken: in pieces, or holed: a tenth of a percent or more of it crushed and flown off as dust)
    if (['plate', 'ice', 'concrete'].includes(id) && solid < 2 && m.dustShare < 0.001) out.brittleWhole++;
    // (crushed particles that no chip took: drawn whole, then hidden, and never seen again)
    if (m.dustLost > 0) { out.dustLost += m.dustLost; out.dustLostAt += `${id} ${m.dustLost} `; }
    if (!m.arrive) out.arriveMissing++;
    else {
      out.arriveUnreached += m.arrive.unreached; out.arriveAt += `${id} ${(m.arrive.first * 1e3).toFixed(3)} ms `;
      const kFirst = m.frameTimes ? m.frameTimes.findLastIndex((a: number) => a <= m.arrive.first + 1e-9) : Math.floor(m.arrive.first * m.fps + 1e-6);
      if (m.wholeFrames - 1 > kFirst) out.wholeLate++;
    }
    if (id === 'brick') { out.clayPieces = solid; out.clayShed = 1 - mass[0] / Math.max(total, 1e-12); }
    const h = p.hold[id];
    if (h) {
      out.through += h.pieces.through; out.chipsThrough += h.chips.through; out.grippedMoved += h.gripped.moved; if (h.ball.worst > p.holdTol) out.ballInto++;
      if (!h.ok) out.holdAt += `${id}: pieces ${h.pieces.through} (${h.pieces.at}), ball ${h.ball.worst} mm, chips ${h.chips.through} (${h.chips.at}), gripped moved ${h.gripped.moved} (${h.gripped.worstMm} mm) `;
    }
    const mo = p.motion[id];
    if (mo) { out.jumps += mo.jumps; out.offPath += mo.offPath; out.restSteps += mo.restSteps; if (mo.jumps || mo.offPath || mo.restSteps) out.motionWorst += `${id}: ${JSON.stringify(mo.worstJump ?? mo.worstOff ?? mo.worstRest)} `; }
  }
  out.dustWorst = p.dust.worst; out.dustAt = p.dust.at; out.dustLimit = p.dust.limit; out.dustTurnsOk = p.dust.turnsOk ? 1 : 0; out.dustTurns = p.dust.turns; out.dustWithinCell = p.dust.withinCell ? 1 : 0; out.dustSizes = p.dust.sizes;
  detail.solids = out;
  return { P: [0, 0, 0] };
};

const HOLD = await checkHold(fileURLToPath(new URL('../../web/public/data/solids', import.meta.url)));

export default graph('solids-baked', g => {
  const metas: any = {}, motion: any = {};
  for (const id of IDS) {
    const f = new URL(`../../web/public/data/solids/${id}/meta.json`, import.meta.url);
    if (existsSync(f)) {
      const m = JSON.parse(readFileSync(f, 'utf8')); metas[id] = { momentum: m.momentum, energy: m.energy, fps: m.fps, pieces: m.pieces, solidPieces: m.solidPieces, pieceMass: m.pieceMass, dustShare: m.dustParticles / m.particles, dustLost: Math.max(0, m.dustParticles - (m.dustGathered ?? 0)), arrive: m.arrive ?? null, wholeFrames: m.whole.frames, frameTimes: m.frameTimes ?? null };
      const r = checkMotion(m, loadDir(fileURLToPath(new URL('.', f))).d);
      motion[id] = { jumps: r.jumps, offPath: r.offPath + r.bendOff, restSteps: r.restSteps, worstJump: r.worstJump, worstOff: r.worstOff, worstRest: r.worstRest };
    }
  }
  const dust = checkDust(fileURLToPath(new URL('../../web/public/data', import.meta.url)));
  const n = g.generate('solids', { code: solidsCode, params: { metas, motion, hold: HOLD, holdTol: HOLD_TOL * 1000, dust: { worst: dust.worstSum, at: dust.worstAt, limit: DUST_LIMIT, turnsOk: dust.turnsOk, turns: JSON.stringify(dust.turns), withinCell: dust.withinCell, sizes: JSON.stringify(dust.sizes) } } });
  g.assert('momentum_balances', n, { expect: ['detail.solids.momentumWorst < 0.01'], values: ['detail.solids.momentumWorst', 'detail.solids.baked'] });
  g.assert('no_energy_made', n, { expect: ['detail.solids.energyOver == 0'], values: ['detail.solids.energyOver'] });
  g.assert('filmed_at_1000_fps_or_more', n, { expect: ['detail.solids.slowFps == 0'], values: ['detail.solids.slowFps'] });
  g.assert('brittle_ones_break', n, { expect: ['detail.solids.brittleWhole == 0'], values: ['detail.solids.brittleWhole'] });
  g.assert('clay_dents', n, { expect: ['detail.solids.clayShed < 0.05'], values: ['detail.solids.clayPieces', 'detail.solids.clayShed'] });
  g.assert('pieces_never_jump', n, { expect: ['detail.solids.jumps == 0', 'detail.solids.offPath == 0'], values: ['detail.solids.jumps', 'detail.solids.offPath', 'detail.solids.motionWorst'] });
  g.assert('pieces_at_rest_stay_still', n, { expect: ['detail.solids.restSteps == 0'], values: ['detail.solids.restSteps', 'detail.solids.motionWorst'] });
  g.assert('dust_chips_few_enough', n, { expect: ['detail.solids.dustWorst < detail.solids.dustLimit'], values: ['detail.solids.dustWorst', 'detail.solids.dustAt'] });
  g.assert('crushed_material_flies_on', n, { expect: ['detail.solids.dustLost == 0'], values: ['detail.solids.dustLost', 'detail.solids.dustLostAt'] });
  g.assert('dust_chips_within_a_cell', n, { expect: ['detail.solids.dustWithinCell == 1'], values: ['detail.solids.dustSizes'] });
  g.assert('cracks_drawn_as_they_come', n, { expect: ['detail.solids.arriveMissing == 0', 'detail.solids.arriveUnreached == 0', 'detail.solids.wholeLate == 0'], values: ['detail.solids.arriveAt', 'detail.solids.arriveMissing', 'detail.solids.arriveUnreached', 'detail.solids.wholeLate'] });
  g.assert('nothing_passes_through_the_stands', n, { expect: ['detail.solids.through == 0', 'detail.solids.ballInto == 0', 'detail.solids.chipsThrough == 0'], values: ['detail.solids.through', 'detail.solids.ballInto', 'detail.solids.chipsThrough', 'detail.solids.holdAt'],
    known: '2026-12-19: 8 pieces up to 2.78 mm into a stand or the floor for a frame or a few: the 110 g ice piece 1.11 mm into its table as it tips, six pine splinters 1.13 to 2.78 mm as they land (Rapier 0.21 stops a piece landing on a corner over several steps), the brick 1.69 mm at the MPM hand-off (the table meets it at the 4 mm grid nodes). Fix: Daedala collision core v2' });
  g.assert('held_pieces_stay_gripped', n, { expect: ['detail.solids.grippedMoved == 0'], values: ['detail.solids.grippedMoved', 'detail.solids.holdAt'] });
  g.assert('dust_chips_each_their_own', n, { expect: ['detail.solids.dustTurnsOk == 1'], values: ['detail.solids.dustTurns'] });
  g.output(n);
});
