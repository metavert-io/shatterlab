// A reinforced concrete beam struck by a drop weight, the same for the bake (tools/bonds/bake-beam.mjs) and checks: Daedala's
// rcBeam (daedala/solvers/bonds: C30/37 concrete in Voronoi pieces with fib Model Code 2010's fracture energy, two 12 mm
// B500B bars in it, held by MC2010's bond-slip law) on two 16 cm steel supports 0.8 m apart, struck at mid-span by a 20 kg
// steel weight (8 m/s in the bake: a 3.3 m fall), all on Rapier rigid bodies. The station's centre is the beam's middle; the
// beam runs along x. Times from the weight's release, 2 mm above the beam (t = 0).
//   createBeamSim(R, station, { dt, mass, speed, span, size }) -> { step(), t, net, beam, world, supports, weight, pose(k),
//     hammer() -> { p, v, r }, events, free() }
import { createRigidWorld } from 'daedala/solvers/rigid';
import { rcBeam } from 'daedala/solvers/bonds';

export const BEAM_SOLVER = 'Bonded concrete and steel: concrete pieces bonded by C30/37\'s strengths, bars that yield and slip (fib Model Code 2010), on Rapier rigid bodies';

export function createBeamSim(R, st, { dt = 2e-6, mass = 20, speed = 8, span = 0.8, support = 0.16, size = [1, 0.12, 0.12], cell = 0.05 } = {}) {
  // (run about the station's own origin O: Rapier's positions are float32, a micrometre a step 10 m out, as large as a
  // concrete bond's stretch at its strength; everything handed out is moved back by O)
  const O = [st.centre[0], 0, st.centre[2]], c = [0, st.centre[1], 0], origin = [c[0] - size[0] / 2, c[1] - size[1] / 2, c[2] - size[2] / 2];
  const fromO = (x, y, z) => [x + O[0], y + O[1], z + O[2]];
  const beam = rcBeam({ size, origin, cell, bars: [{ y: 0.025, z: 0.03, d: 0.012 }, { y: 0.025, z: 0.09, d: 0.012 }], segment: 0.1 });
  const world = createRigidWorld(R, { dt, maxSpeed: 150, size: 0.05, gap: 0.0005, friction: 0.6, restitution: 0 });
  const box = (cc, h) => { const V = [], I = []; for (let k = 0; k < 8; k++) V.push(cc[0] + (k & 1 ? h[0] : -h[0]), cc[1] + (k & 2 ? h[1] : -h[1]), cc[2] + (k & 4 ? h[2] : -h[2])); for (const f of [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]) I.push(f[0], f[1], f[2], f[0], f[2], f[3]); return [new Float32Array(V), new Uint32Array(I)]; };
  const supports = [-span / 2, span / 2].map(dx => ({ centre: [c[0] + dx, origin[1] - 0.1, c[2]], half: [support / 2, 0.1, 0.1] }));
  for (const s of supports) world.addStatic(...box(s.centre, s.half));
  const ks = world.addPieces(beam.pieces);
  const net = world.addBonds(beam.bonds, { groupOf: beam.groupOf });
  const r = Math.cbrt(mass / 7850 / (4 / 3 * Math.PI));
  const weight = world.addSphere([c[0], origin[1] + size[1] + r + 0.002, c[2]], r, { density: 7850, velocity: [0, -speed, 0], restitution: 0.2 });
  const events = [];
  let t = 0, hit = false;
  return {
    beam, world, net, supports, weight, r, pieces: ks, dt, get t() { return t; },
    step() {
      world.step(); t += dt;
      const b = world.body(weight), v = b.linvel();
      if (!hit && v.y > -speed + 0.3) { hit = true; const p = b.translation(); events.push({ t: +t.toFixed(6), kind: 'hit', p: fromO(p.x, p.y - r, p.z), speed, energy: +(0.5 * mass * speed * speed).toFixed(1), mass, size: 2 * r, material: 'concrete' }); }
      for (const e of net.events) {
        const prev = events[events.length - 1], kind = e.kind === 'concrete' ? 'crack' : e.kind === 'slip' ? 'split' : 'break', at = fromO(...e.at);
        if (prev && prev.t === +t.toFixed(6) && prev.kind === kind && Math.hypot(prev.p[0] - at[0], prev.p[1] - at[1], prev.p[2] - at[2]) < 0.05) { prev.count++; continue; }
        events.push({ t: +t.toFixed(6), kind, p: at.map(x => +x.toFixed(4)), speed: 0, energy: 0, mass: 0, size: 0.05, count: 1, material: e.kind === 'concrete' ? 'concrete' : 'steel', mode: e.mode });
      }
    },
    pose(k) { const { t: tt, q } = world.transform(k), [x, y, z] = fromO(tt.x, tt.y, tt.z); return { t: { x, y, z }, q }; },
    hammer() { const b = world.body(weight), p = b.translation(), v = b.linvel(); return { p: fromO(p.x, p.y, p.z), v: [v.x, v.y, v.z], r }; },
    origin: O, supportsWorld: () => supports.map(sp => ({ centre: fromO(...sp.centre), half: sp.half })),
    events,
    free() { world.free(); },
  };
}
