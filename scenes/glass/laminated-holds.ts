// Laminated glass (3 mm + 0.76 mm PVB + 3 mm) against what was measured, by Daedala's laminate (PVB's membrane with its
// measured stiffness, failure strain and damping, on the cloth solver):
//  - UN ECE R43 Annex 6: a 2.26 kg steel ball dropped 4 m (88.7 J) onto a 300 mm square must not pass through: held;
//  - Kida, Suzuki, Kakishima, Itou and Oda 1990 (Materials System 9, 83): a 2.257 kg, 80.2 mm steel ball dropped on a 300 mm
//    square held on its edges perforates at 90-144 J for 0.5-1.0 mm of PVB (about 113 J for 0.76 mm, interpolated): the
//    model's lowest tearing energy is checked against that;
//  - the Gauntlet's own ball fired slowly (20 m/s, 103 J) is held; the tearing speed for that ball (50 mm, 0.51 kg) is not
//    a measurement: no data was found for so small a ball.
import { graph } from 'daedala';
import { createLaminate } from 'daedala/solvers/glass-laminate';

const frame = { origin: [0, 1.5, 0], U: [0, 0, -1], V: [0, 1, 0], N: [1, 0, 0] };
const strike = ({ W = 0.3, H = 0.3, mass = 2.257, R = 0.0401, v, T = 0.06, extra = {} }: any) => {
  const L: any = createLaminate({ width: W, height: H, frame, impact: [0, 0], ball: { p: [-R - 0.004, 1.5, 0], v: [v, 0, 0], mass, radius: R }, spacing: 0.01, ...extra });
  let sag = 0; for (let t = 0; t < T; t += 0.002) { L.step(0.002); sag = Math.max(sag, L.sag()); }
  return { L, torn: L.torn ? 1 : 0, held: L.held ? 1 : 0, sag, energy: 0.5 * mass * v * v, rebound: L.ball.vOut ? -L.ball.vOut[0] / v : 0 };
};
const keep = ({ params, detail }: any) => { detail.lam = params.r; return { P: [0, 0, 0] }; };

export default graph('laminated_holds', g => {
  const r43 = strike({ mass: 2.26, R: 0.041, v: Math.sqrt(2 * 9.81 * 4) });
  const n1 = g.generate('r43', { code: keep, params: { r: { torn: r43.torn, held: r43.held, energy: r43.energy, sag: r43.sag } } });
  g.assert('r43_ball_held', n1, { expect: ['detail.lam.torn == 0', 'detail.lam.held == 1'], values: ['detail.lam.energy', 'detail.lam.sag'] });
  // Kida et al.'s penetration energy: the lowest speed that tears the sheet, by halving
  let lo = 6, hi = 14;
  for (let k = 0; k < 6; k++) { const m = (lo + hi) / 2; if (strike({ v: m, T: 0.05 }).torn) hi = m; else lo = m; }
  const Ep = 0.5 * 2.257 * ((lo + hi) / 2) ** 2;
  const n2 = g.generate('kida', { code: keep, params: { r: { energy: Ep } } });
  g.assert('kida_penetration_energy', n2, { expect: ['detail.lam.energy > 90', 'detail.lam.energy < 144', 'abs(detail.lam.energy - 113) < 17'], values: ['detail.lam.energy'] });
  const slow = strike({ W: 0.5, H: 0.5, mass: 0.5138, R: 0.025, v: 20, T: 0.1 }), elastic = strike({ W: 0.5, H: 0.5, mass: 0.5138, R: 0.025, v: 20, T: 0.1, extra: { loss: 0 } });
  const n3 = g.generate('gauntlet_20', { code: keep, params: { r: { torn: slow.torn, held: slow.held, sag: slow.sag, energy: slow.energy, rebound: slow.rebound, elastic: elastic.rebound } } });
  g.assert('slow_ball_held', n3, { expect: ['detail.lam.torn == 0', 'detail.lam.held == 1', 'detail.lam.sag > 0.02'], values: ['detail.lam.energy', 'detail.lam.sag'] });
  // (a ball this light gives most of its energy to the heavy sheet even when the sheet is elastic: its rebound is small
  // either way, so the damping is checked with Kida's heavy ball in Daedala's test, and here only reported)
  g.output(n1);
});
