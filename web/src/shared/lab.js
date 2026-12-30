// The lab's layout for the page and the bakes (browser-safe): lab.json (written from scenes/lab.ts) and the ball's free
// flight between the stations, the same integration scenes/lab.ts uses (gravity, drag: see its header).
//   import { lab, stationById, fly, flyToX } from '../shared/lab.js'
import lab from './lab.json' with { type: 'json' };
export { lab };
export const stationById = id => lab.stations.find(s => s.id === id) ?? null;

// RK4 at dt (0.1 ms) from p, v until until(p, v); returns { p, v, t }
// (tMax: stop there, the last step shortened to land on it)
export function fly(p0, v0, until, dt = 1e-4, tMax = 3) {
  const { rho, cd, g } = lab.air, B = lab.ball;
  const k = 0.5 * rho * cd * Math.PI * (B.diameter / 2) ** 2 / B.mass;
  const acc = v => { const s = Math.hypot(v[0], v[1], v[2]); return [-k * s * v[0], -g - k * s * v[1], -k * s * v[2]]; };
  let p = [...p0], v = [...v0], t = 0;
  while (!until(p, v, t) && t < tMax - 1e-12) {
    const h = Math.min(dt, tMax - t);
    const a1 = acc(v), v1 = v, v2 = v.map((x, c) => x + a1[c] * h / 2), a2 = acc(v2), v3 = v.map((x, c) => x + a2[c] * h / 2), a3 = acc(v3), v4 = v.map((x, c) => x + a3[c] * h), a4 = acc(v4);
    p = p.map((x, c) => x + h / 6 * (v1[c] + 2 * v2[c] + 2 * v3[c] + v4[c]));
    v = v.map((x, c) => x + h / 6 * (a1[c] + 2 * a2[c] + 2 * a3[c] + a4[c]));
    t += h;
  }
  return { p, v, t };
}
// to the plane x = X (or until the ball falls to the floor)
export const flyToX = (p, v, X) => fly(p, v, q => q[0] >= X || q[1] < lab.ball.diameter / 2);
// the muzzle state for a speed
export const muzzleState = speed => ({ p: [...lab.cannon.muzzle], v: lab.cannon.aim.map(c => c * speed) });
