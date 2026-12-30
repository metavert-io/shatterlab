// The ball's free flight between the stations (scenes/lab.ts's fly, the same integration the page and the chain use),
// checked against what it must give:
//   - without air it falls as a body in a vacuum: 1/2 g t^2 (1.25 m from rest in sqrt(2 h / g) = 0.505 s);
//   - with air, its deceleration at 60 m/s is the drag law's: F / m = 1/2 rho Cd A v^2 / m = 3.88 m/s^2 for a 50 mm,
//     0.514 kg steel ball (rho 1.204 kg/m^3, Cd 0.47: White, Fluid Mechanics, fig. 7.16);
//   - the drag coefficient is used only where it holds: Re = rho v d / mu (mu = 1.81e-5 Pa s at 20 C) below the drag
//     crisis at about 3e5 (White, fig. 7.16), at the Gauntlet's fastest;
//   - fired level at 60 m/s, over the line's 10 m it drops about 1/2 g (10 / 60)^2 = 0.14 m (a little more, as drag
//     slows it).
//   npm test
import { graph } from 'daedala';
import { fly, BALL, AIR, GAUNTLET_SPEED } from '../lab.ts';

export const flightCode = ({ params: p, detail }: any) => {
  const vac = fly([0, p.h, 0], [0, 0, 0], q => q[1] <= 0, 1e-5, 5, 0);
  const a = fly([0, 1, 0], [p.v, 0, 0], (_q, _v) => false, 1e-5, 1e-3);
  const decel = (p.v - a.v[0]) / 1e-3;
  const lvl = fly([0, 1.25, 0], [p.v, 0, 0], q => q[0] >= 10, 1e-4, 3);
  detail.flight = { vacuumTime: vac.t, vacuumLaw: Math.sqrt(2 * p.h / AIR.g), decel, decelLaw: 0.5 * AIR.rho * AIR.cd * Math.PI * (BALL.diameter / 2) ** 2 * p.v ** 2 / BALL.mass, reynolds: AIR.rho * p.v * BALL.diameter / 1.81e-5, drop10m: 1.25 - lvl.p[1], dropVacuum: 0.5 * AIR.g * (10 / p.v) ** 2 };
  return { P: [0, 0, 0] };
};

export default graph('flight', g => {
  const n = g.generate('flight', { code: flightCode, params: { h: 1.25, v: GAUNTLET_SPEED } });
  g.assert('falls_as_in_vacuum', n, { expect: ['approx(detail.flight.vacuumTime, detail.flight.vacuumLaw, 1e-3)'], values: ['detail.flight.vacuumTime', 'detail.flight.vacuumLaw'] });
  g.assert('drag_is_the_law', n, { expect: ['approx(detail.flight.decel, detail.flight.decelLaw, 0.01)', 'detail.flight.decel > 3.8', 'detail.flight.decel < 4.0'], values: ['detail.flight.decel', 'detail.flight.decelLaw'] });
  g.assert('below_the_drag_crisis', n, { expect: ['detail.flight.reynolds < 3e5'], values: ['detail.flight.reynolds'] });
  g.assert('drops_over_the_line', n, { expect: ['detail.flight.drop10m > detail.flight.dropVacuum', 'detail.flight.drop10m < detail.flight.dropVacuum * 1.2'], values: ['detail.flight.drop10m', 'detail.flight.dropVacuum'] });
  g.output(n);
});
