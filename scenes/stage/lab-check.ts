// The lab's layout checked: every station on the ball's path (its target spans the path where the ball crosses it), in
// order along +x with free flight between their windows (at least 10 cm), its windows not overlapping, inside the studio and above the floor, its clamps
// touching its target; the ball's mass from its size; lab.json the same as scenes/lab.ts gives.
//   npm test   (or: npm run daedala -- test scenes/stage/lab-check.ts)
import { graph } from 'daedala';
import { readFileSync } from 'node:fs';
import { buildLab } from '../lab.ts';

export const labCode = ({ params: p, detail }: any) => {
  const L = p.lab, S = L.stations.filter((s: any) => !s.set);
  let offPath = 0, order = 0, overlap = 0, outside = 0, belowFloor = 0, looseClamps = 0, minGap = Infinity;
  for (let i = 0; i < S.length; i++) {
    const s = S[i], T = s.target, y = s.impact[1] - s.centre[1];
    // the path's height at the centre plane inside the target's height, a ball's radius in from its edges
    if (!(y > T.min[1] + L.ball.diameter / 2 && y < T.max[1] - L.ball.diameter / 2)) offPath++;
    if (s.centre[1] + T.min[1] < -1e-6) belowFloor++;
    if (s.window.entry >= s.centre[0] + T.min[0] || s.window.exit <= s.centre[0] + T.max[0]) outside++;
    if (i > 0) {
      const q = S[i - 1];
      if (s.centre[0] <= q.centre[0]) order++;
      if (s.window.entry < q.window.exit) overlap++;
      minGap = Math.min(minGap, s.window.entry - q.window.exit);
    }
    for (const c of s.stand.clamps) {
      // a clamp box must overlap its target's box
      const lo = c.centre.map((x: number, k: number) => x - c.size[k] / 2), hi = c.centre.map((x: number, k: number) => x + c.size[k] / 2);
      const tl = T.min.map((x: number, k: number) => x + s.centre[k]), th = T.max.map((x: number, k: number) => x + s.centre[k]);
      if (![0, 1, 2].every(k => lo[k] < th[k] && hi[k] > tl[k])) looseClamps++;
    }
    const F = L.studio.floor;
    if (s.centre[0] < F.min[0] || s.centre[0] > F.max[0] || s.centre[2] < L.studio.backdrop.z) outside++;
  }
  detail.lab = { stations: S.length, offPath, order, overlap, outside, belowFloor, looseClamps, minGap, ballMass: L.ball.mass, same: p.same ? 1 : 0, lastSpeed: S[S.length - 1].nominal.speedIn };
  return { P: [0, 0, 0] };
};

export default graph('lab', g => {
  const lab = buildLab();
  let same = false;
  try { same = JSON.stringify(JSON.parse(readFileSync(new URL('../../web/src/shared/lab.json', import.meta.url), 'utf8'))) === JSON.stringify(lab); } catch { same = false; }
  const n = g.generate('layout', { code: labCode, params: { lab, same } });
  g.assert('stations_on_the_path', n, { expect: ['detail.lab.offPath == 0', 'detail.lab.belowFloor == 0', 'detail.lab.stations == 11'], values: ['detail.lab.offPath', 'detail.lab.stations'] });
  g.assert('stations_in_order', n, { expect: ['detail.lab.order == 0', 'detail.lab.overlap == 0', 'detail.lab.minGap > 0.1', 'detail.lab.outside == 0'], values: ['detail.lab.minGap', 'detail.lab.outside'] });
  g.assert('targets_held', n, { expect: ['detail.lab.looseClamps == 0'], values: ['detail.lab.looseClamps'] });
  // a 50 mm steel ball at 7,850 kg/m3 is 0.514 kg
  g.assert('ball_is_50_mm_of_steel', n, { expect: ['approx(detail.lab.ballMass, 0.514, 0.005)'], values: ['detail.lab.ballMass'] });
  g.assert('lab_json_current', n, { expect: ['detail.lab.same == 1'], values: ['detail.lab.same'] });
  g.output(n);
});
