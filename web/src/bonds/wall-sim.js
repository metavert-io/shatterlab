// The brick wall struck by the ball: Daedala's rigid world (Rapier) with its bond network (daedala/solvers/bonds), the
// same for the bake and the page's live mode. Times from the ball at the station's entry plane (t = 0); world coordinates.
//   createWallSim(R, station, { ballIn: { p, v }, ball: { diameter, mass }, dt, soften, wall (buildWall's) })
//   -> { step() (one substep), t, dt, wall, world, net, ballPiece, pose(k) -> { t, q }, ball() -> { p, v }, events (all so
//        far, the contract's form), ballOut (once known), done(), totals() }
// Bake: the bonds' measured stiffness and a 5 us substep. Live: `soften` divides their stiffness (and their strengths by its
// square root, so an impact still breaks the same bonds) so a page can take 40 us substeps.
import { createRigidWorld } from 'daedala/solvers/rigid';
import { MASONRY } from 'daedala/solvers/bonds';
import { buildWall } from './wall-build.js';

export const WALL_SOLVER = 'Bonded bricks: a network of mortar and brick bonds (tension, shear, compression, fracture energy) on Rapier rigid bodies';

export function createWallSim(R, st, { ballIn, ball = { diameter: 0.05, mass: 0.5138 }, dt = 5e-6, soften = 1, wall = null, impact = null } = {}) {
  const W = wall ?? buildWall(st, impact ? { impact } : {});
  // Rapier keeps positions in float32: 10 m from the origin that is a micrometre a step, the size of a bond's stretch at its
  // strength (0.16 MPa over 60 GPa/m: 2.7 um). So the run is done about the station's own origin, O, and moved back out.
  const O = [st.centre[0], 0, st.centre[2]], toO = p => [p[0] - O[0], p[1] - O[1], p[2] - O[2]], fromO = (x, y, z) => [x + O[0], y + O[1], z + O[2]];
  const world = createRigidWorld(R, { dt, maxSpeed: 150, size: 0.1, gap: 0.001, friction: MASONRY.friction, restitution: 0 });
  const y0 = st.target.base ?? 0, F = 8;
  world.addStatic(new Float32Array([-F, y0, -F, F, y0, -F, F, y0, F, -F, y0, F]), new Uint32Array([0, 2, 1, 0, 3, 2]));
  const ks = world.addPieces(W.pieces.map(p => ({ ...p, c: toO(p.c) })));
  const net = world.addBonds(W.bonds.map(b => ({ ...b, at: toO(b.at) })), { soften });
  const r = ball.diameter / 2, density = ball.mass / (4 / 3 * Math.PI * r ** 3);
  const ballPiece = world.addSphere(toO(ballIn.p), r, { density, velocity: ballIn.v.slice(), restitution: 0.3, ccd: soften > 1 });
  const events = [], KE = v => 0.5 * ball.mass * (v.x * v.x + v.y * v.y + v.z * v.z);
  let t = 0, hit = false, ballOut = null, lastV = ballIn.v.slice(), quiet = 0;
  const pieceMass = k => world.body(k).mass();
  return {
    wall: W, world, net, ballPiece, get t() { return t; }, dt, pieces: ks,
    step() {
      world.step(); t += dt;
      const b = world.body(ballPiece), v = b.linvel(), pO = b.translation(), [px, py, pz] = fromO(pO.x, pO.y, pO.z), p = { x: px, y: py, z: pz };
      const dv = Math.hypot(v.x - lastV[0], v.y - lastV[1], v.z - lastV[2]);
      if (!hit && dv > 0.3) { hit = true; events.push({ t: +t.toFixed(6), kind: 'hit', p: [p.x + r, p.y, p.z], speed: +Math.hypot(...lastV).toFixed(2), energy: +(0.5 * ball.mass * (lastV[0] ** 2 + lastV[1] ** 2 + lastV[2] ** 2)).toFixed(2), mass: ball.mass, size: ball.diameter, material: 'brick' }); }
      lastV = [v.x, v.y, v.z];
      for (const e of net.events) {
        const B = net.list[e.bond], k = B.b >= 0 ? B.b : B.a, vb = world.velocity(k);
        const prev = events[events.length - 1];
        // one event a joint and a step at most, merged when breaks fall within 5 cm of each other in the same step
        const at = fromO(...e.at);
        if (prev && prev.t === +t.toFixed(6) && prev.kind === (e.kind === 'brick' ? 'break' : 'crack') && Math.hypot(prev.p[0] - at[0], prev.p[1] - at[1], prev.p[2] - at[2]) < 0.05) { prev.count++; continue; }
        events.push({ t: +t.toFixed(6), kind: e.kind === 'brick' ? 'break' : 'crack', p: at.map(x => +x.toFixed(4)), speed: +Math.hypot(vb.x, vb.y, vb.z).toFixed(3), energy: 0, mass: +pieceMass(k).toFixed(3), size: 0.1, count: 1, material: e.kind === 'brick' ? 'brick' : 'mortar', mode: e.mode });
      }
      if (!ballOut && p.x > st.window.exit) ballOut = { t: +t.toFixed(6), p: [p.x, p.y, p.z], v: [v.x, v.y, v.z] };
      if (!ballOut && (v.x < 0 && p.x < st.window.entry)) ballOut = { stopped: true, t: +t.toFixed(6), p: [p.x, p.y, p.z], v: [v.x, v.y, v.z] };
      quiet = Math.hypot(v.x, v.y, v.z) < 0.05 ? quiet + dt : 0;
    },
    pose(k) { const { t: tt, q } = world.transform(k), [x, y, z] = fromO(tt.x, tt.y, tt.z); return { t: { x, y, z }, q }; },
    ball() { const b = world.body(ballPiece), p = b.translation(), v = b.linvel(); return { p: fromO(p.x, p.y, p.z), v: [v.x, v.y, v.z] }; },
    origin: O,
    events,
    get ballOut() { return ballOut; },
    settle() { if (!ballOut) { const b = this.ball(); ballOut = { stopped: true, t: +t.toFixed(6), p: b.p, v: b.v }; } return ballOut; },
    // the ball's momentum lost and what the pieces gained (with the floor's and gravity's share in between)
    totals() {
      let px = 0, py = 0, pz = 0, ke = 0; for (const k of ks) { const b = world.body(k), v = b.linvel(), m = b.mass(); px += m * v.x; py += m * v.y; pz += m * v.z; ke += 0.5 * m * (v.x * v.x + v.y * v.y + v.z * v.z); }
      const b = world.body(ballPiece), v = b.linvel();
      return { pieces: [px, py, pz], piecesKE: ke, ball: [ball.mass * v.x, ball.mass * v.y, ball.mass * v.z], ballKE: KE(v) };
    },
    free() { world.free(); },
  };
}
