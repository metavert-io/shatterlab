// A sheet of paper, cardboard or woven cotton held in a frame and struck by the ball (a single shot, or the finale's):
// Daedala's cloth solver with tearing (daedala/solvers/cloth: `tear`, its measured materials TEAR_MATERIALS), the sheet
// parting along the line of greatest strain (paper and board ragged, the cloth along its threads). The ball pushes the
// sheet's points out of itself and gives up the momentum it hands them (a dynamic ball, not a prescribed one).
// The sheet stands in the plane x = station.centre[0], facing the ball (it comes along +x), w x h, held round its edge.
//   createTearSim(station, { material, w, h, spacing, ballIn: { p, v }, ball: { diameter, mass } })
//   -> { cloth, step(dt, substeps), ball: { p, v }, events, sheet, material }
import { createCloth, tearSheet, tearMaterial } from 'daedala/solvers/cloth';

export const TEAR_SOLVER = 'Cloth that tears (XPBD): edges open at their strain at break, tips at the tear energy (daedala/solvers/cloth)';

export function createTearSim(st, { material = 'paper', w = 0.4, h = 0.4, spacing = 0.005, ballIn, ball = { diameter: 0.05, mass: 0.5138 }, every = 1, perCheck = 1 } = {}) {
  const C = st.centre, M = tearMaterial({ material, every, perCheck });
  // built in x-y (plane 'xy', facing z) about its corner, then turned 90 degrees about y, (x, y, z) -> (z, y, -x), onto the station
  const sh = tearSheet({ w, h, spacing, jitter: M.weave ? 0 : 0.3, plane: 'xy', origin: [-w / 2, -h / 2, 0], seed: 3 });
  const n = sh.P.length / 3, P = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const x = sh.P[i * 3], y = sh.P[i * 3 + 1], z = sh.P[i * 3 + 2]; P[i * 3] = C[0] + z; P[i * 3 + 1] = C[1] + y; P[i * 3 + 2] = C[2] - x; }
  const pinned = new Uint8Array(n);
  for (let i = 0; i < n; i++) { const x = sh.P[i * 3], y = sh.P[i * 3 + 1]; if (Math.abs(x) > w / 2 - spacing * 0.6 || Math.abs(y) > h / 2 - spacing * 0.6) pinned[i] = 1; }
  const R = ball.diameter / 2, B = { p: ballIn.p.slice(), v: ballIn.v.slice() }, events = [];
  let t = 0, hit = false, tornSeen = 0;
  // the ball: points inside it are moved to its surface; the momentum that gives them comes out of the ball
  const contact = (Pc, prev, hh, mass, pin) => {
    // (the ball moves with the cloth's own substeps: called once each, after its constraints)
    B.v[1] -= 9.81 * hh; B.p[0] += B.v[0] * hh; B.p[1] += B.v[1] * hh; B.p[2] += B.v[2] * hh; t += hh;
    let jx = 0, jy = 0, jz = 0;
    for (let i = 0; i < cloth.n; i++) {
      if (pin[i]) continue;
      const dx = Pc[i * 3] - B.p[0], dy = Pc[i * 3 + 1] - B.p[1], dz = Pc[i * 3 + 2] - B.p[2];
      if (Math.abs(dx) > R || Math.abs(dy) > R || Math.abs(dz) > R) continue;
      const d = Math.hypot(dx, dy, dz); if (d >= R || d < 1e-9) continue;
      const k = R / d - 1, m = mass(i);
      Pc[i * 3] += dx * k; Pc[i * 3 + 1] += dy * k; Pc[i * 3 + 2] += dz * k;
      jx += m * dx * k / hh; jy += m * dy * k / hh; jz += m * dz * k / hh;
    }
    B.v[0] -= jx / ball.mass; B.v[1] -= jy / ball.mass; B.v[2] -= jz / ball.mass;
    if (!hit && Math.hypot(jx, jy, jz) > 0) { hit = true; events.push({ t, kind: 'hit', p: B.p.slice(), speed: Math.hypot(...B.v), energy: 0.5 * ball.mass * (B.v[0] ** 2 + B.v[1] ** 2 + B.v[2] ** 2), mass: ball.mass, size: ball.diameter, material }); }
  };
  const cloth = createCloth({ P, tris: sh.tris, pinned, damping: 1, bend: M.bend, gravity: 9.81, contact, tear: M });
  return {
    cloth, sheet: sh, material: M, ball: B, events, get t() { return t; },
    step(dt, substeps) {
      cloth.step(dt, substeps);
      if (cloth.cuts > tornSeen) { events.push({ t, kind: 'tear', p: B.p.slice(), speed: Math.hypot(...B.v), energy: 0, mass: 0, size: 0, count: cloth.cuts - tornSeen, material }); tornSeen = cloth.cuts; }
    },
  };
}
