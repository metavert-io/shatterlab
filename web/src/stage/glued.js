// STAGE's placeholder run (browser-safe; the bake and the page's live mode run the same code): a target cut into pieces by
// Daedala's fracture, struck by the ball, in Rapier (the rigid solver's engine). Every piece starts held where it is (a fixed
// body), as if glued to its neighbours; a piece is let go (becomes a dynamic body of its own):
//   - when the ball is about to touch it (its bounding sphere within the ball's reach this step), so the ball trades
//     momentum with that piece alone, never with the whole target as one body (a glued body struck at 60 m/s would take
//     the blow with its whole mass, or stop the ball dead if it is held);
//   - when a moving piece or the ball pushes on it harder than the glue holds (Rapier's contact force: an impulse over the
//     step, so `glue` is a force at the run's step);
//   - when it is no longer joined, through held neighbours, to anything that holds the target (a clamp, the table, the
//     floor): it falls.
// The ball is a steel sphere with continuous collision detection. Momentum is the engine's: the ball slows by what it
// gives the pieces it meets.
//
// createGluedRun(R, { lab, station, pieces: [{ c: [x, y, z], hull: Float32Array (about c), r }], neighbours: [[i, j]],
//   anchored: Uint8Array (1: touches what holds the target), glue (N), density (kg/m^3), statics: [{ min, max }] (boxes),
//   ballIn: { p, v }, dt (s), friction, restitution })
// -> { step(dt?), t, ball() -> { p, v, inside }, transform(k) -> { p, q }, released: Uint8Array, events: [...], ballOut,
//      free() }
export function createGluedRun(R, o) {
  const lab = o.lab, st = o.station, B = lab.ball;
  // (Rapier works in float32: about the station's own centre, not the lab's origin 10 m off, so a piece's place resolves
  // to a fraction of a micrometre; everything in is moved by -O, everything out by +O)
  const O = st.centre, L = v => [v[0] - O[0], v[1] - O[1], v[2] - O[2]], W = v => [v[0] + O[0], v[1] + O[1], v[2] + O[2]];
  const world = new R.World({ x: 0, y: -lab.air.g, z: 0 });
  world.timestep = o.dt ?? 5e-5;
  // Rapier caps a body's speed at about 400 x lengthUnit m/s (0.05 gave 20 m/s): 0.5 lets shards go 200 m/s, twice the
  // fastest a 60 m/s ball can throw a light piece ahead of it
  world.lengthUnit = 0.5;
  const friction = o.friction ?? 0.5, restitution = o.restitution ?? 0.15, glue = o.glue ?? 1e4;
  // the floor, and the boxes that hold the target (clamps, the table's top): fixed
  const boxCollider = (lo, hi) => {
    const c = [0, 1, 2].map(k => (lo[k] + hi[k]) / 2), h = [0, 1, 2].map(k => Math.max((hi[k] - lo[k]) / 2, 1e-4));
    return world.createCollider(R.ColliderDesc.cuboid(h[0], h[1], h[2]).setTranslation(c[0], c[1], c[2]).setFriction(friction).setRestitution(restitution));
  };
  boxCollider(L([-10, -0.2, -10]), L([40, 0, 10]));
  for (const b of o.statics ?? []) boxCollider(L(b.min), L(b.max));

  // the pieces, each a fixed body until let go
  const N = o.pieces.length, bodies = new Array(N), cols = new Array(N), handleOf = new Map();
  const released = new Uint8Array(N), events = [];
  const colliderFor = (k, body) => {
    const desc = R.ColliderDesc.convexHull(o.pieces[k].hull);
    if (!desc) throw new Error(`piece ${k} of ${st.id} has no hull`);
    desc.setDensity(o.density ?? 2500).setFriction(friction).setRestitution(restitution).setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(glue);
    const col = world.createCollider(desc, body); handleOf.set(col.handle, k); return col;
  };
  for (let k = 0; k < N; k++) {
    const p = o.pieces[k], c = L(p.c);
    bodies[k] = world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(c[0], c[1], c[2]));
    cols[k] = colliderFor(k, bodies[k]);
  }
  // who is joined to whom, and what holds the target
  const adj = Array.from({ length: N }, () => []);
  for (const [i, j] of o.neighbours ?? []) { adj[i].push(j); adj[j].push(i); }
  const anchored = o.anchored ?? new Uint8Array(N);

  // the ball
  const ballBody = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(...L(o.ballIn.p)).setLinvel(...o.ballIn.v).setCcdEnabled(true).setCanSleep(false));
  const ballCol = world.createCollider(R.ColliderDesc.ball(B.diameter / 2).setDensity(B.mass / (Math.PI / 6 * B.diameter ** 3)).setFriction(0.3).setRestitution(0.3), ballBody);
  void ballCol;
  const queue = new R.EventQueue(true);
  let t = 0, ballOut = null, firstHit = -1, pending = false;

  // the glue's impulse (N s): what a piece must carry into a held neighbour to break it off
  const glueImpulse = o.glueImpulse ?? glue * 5e-5;
  const mass = o.pieces.map(p => (p.volume ?? (4 / 3) * Math.PI * p.r ** 3 * 0.3) * (o.density ?? 2500)), movers = [];
  const release = (k, why, v = null) => {
    if (released[k]) return;
    released[k] = 1; movers.push(k);
    // a new dynamic body in the held one's place (as the rigid solver breaks a piece off: its mass from its own collider)
    const old = bodies[k], tr = old.translation(), rot = old.rotation();
    handleOf.delete(cols[k].handle); world.removeRigidBody(old);
    const desc = R.RigidBodyDesc.dynamic().setTranslation(tr.x, tr.y, tr.z).setRotation(rot).setCcdEnabled(true);
    if (v) desc.setLinvel(v[0], v[1], v[2]);
    const b = bodies[k] = world.createRigidBody(desc);
    cols[k] = colliderFor(k, b);
    events.push({ t, kind: 'release', piece: k, why, p: W([tr.x, tr.y, tr.z]) });
    pending = true;
  };
  // after letting pieces go: whatever is no longer joined to a hold falls
  const settleHolds = () => {
    pending = false;
    const seen = new Uint8Array(N), stack = [];
    for (let k = 0; k < N; k++) if (!released[k] && anchored[k]) { seen[k] = 1; stack.push(k); }
    while (stack.length) { const k = stack.pop(); for (const j of adj[k]) if (!released[j] && !seen[j]) { seen[j] = 1; stack.push(j); } }
    for (let k = 0; k < N; k++) if (!released[k] && !seen[k]) release(k, 'fall');
  };

  function step(dt) {
    if (dt) world.timestep = dt;
    const h = world.timestep;
    // the ball's reach this step: let go of every held piece it could touch
    const bp = ballBody.translation(), bv = ballBody.linvel(), speed = Math.hypot(bv.x, bv.y, bv.z), reach = B.diameter / 2 + speed * h * 1.5 + 0.002;
    // the plug the ball punches out: a cone widening through the target's depth at about 30 degrees from the line of travel
    // (a brittle plate struck by a ball drives out a cone wider at its back face; GLASS's measured cone is 32 degrees),
    // a little wider than the ball at the struck face
    const vh = speed > 1e-6 ? [bv.x / speed, bv.y / speed, bv.z / speed] : [1, 0, 0], front = st.target.min[0];
    const punchAt = x => B.diameter / 2 * (o.punch ?? 1.15) + Math.max(0, x - front) * 0.58;
    for (let k = 0; k < N; k++) {
      if (released[k]) continue;
      const c = L(o.pieces[k].c), d = Math.hypot(c[0] - bp.x, c[1] - bp.y, c[2] - bp.z), pr = o.pieces[k].r;
      // the plug the ball punches out: what lies on its way, a little wider than the ball (the cone a blow drives out of
      // the back of a brittle plate is wider than what struck it), as the ball reaches it
      const rel = [c[0] - bp.x, c[1] - bp.y, c[2] - bp.z], along = rel[0] * vh[0] + rel[1] * vh[1] + rel[2] * vh[2];
      const perp = Math.hypot(rel[0] - along * vh[0], rel[1] - along * vh[1], rel[2] - along * vh[2]);
      if (along > -pr && along < reach + pr && perp < punchAt(c[0]) + pr * 0.5) { release(k, 'ball'); if (firstHit < 0) { firstHit = t; events.push({ t, kind: 'hit', p: W([bp.x, bp.y, bp.z]), speed }); } continue; }
      if (d < reach + pr) {
        // its own hull's nearest point: the piece's support toward the ball
        const hull = o.pieces[k].hull, dir = [bp.x - c[0], bp.y - c[1], bp.z - c[2]], dl = Math.hypot(...dir) || 1;
        let s = -Infinity; for (let i = 0; i < hull.length; i += 3) s = Math.max(s, (hull[i] * dir[0] + hull[i + 1] * dir[1] + hull[i + 2] * dir[2]) / dl);
        if (dl - s < reach) { release(k, 'ball'); if (firstHit < 0) { firstHit = t; events.push({ t, kind: 'hit', p: W([bp.x, bp.y, bp.z]), speed }); } }
      }
    }
    // a moving piece about to strike a held neighbour with more momentum than the glue's impulse lets it go first: the two
    // then trade momentum as pieces (held, the neighbour would throw it back as a wall would)
    for (let m = 0; m < movers.length; m++) {
      const i = movers[m], vi = bodies[i].linvel(), sp = Math.hypot(vi.x, vi.y, vi.z);
      if (sp < 0.5) continue;
      const pi = bodies[i].translation(), mom = mass[i] * sp;
      for (const j of adj[i]) {
        if (released[j]) continue;
        const c = L(o.pieces[j].c), toward = (c[0] - pi.x) * vi.x + (c[1] - pi.y) * vi.y + (c[2] - pi.z) * vi.z;
        if (toward > 0 && mom * toward / (sp * Math.hypot(c[0] - pi.x, c[1] - pi.y, c[2] - pi.z) || 1) > glueImpulse) release(j, 'push');
      }
    }
    if (pending) settleHolds();
    world.step(queue);
    t += h;
    const hit = [];
    queue.drainContactForceEvents(e => { if (e.totalForceMagnitude() < glue) return; for (const hh of [e.collider1(), e.collider2()]) { const k = handleOf.get(hh); if (k !== undefined && !released[k]) hit.push(k); } });
    for (const k of hit) release(k, 'force');
    if (pending) settleHolds();
    // the ball leaves the station's window, or stays
    const q = ballBody.translation(), v = ballBody.linvel();
    if (!ballOut && q.x >= st.window.exit - O[0]) ballOut = { t, p: W([q.x, q.y, q.z]), v: [v.x, v.y, v.z] };
  }
  return {
    step, world,
    get t() { return t; }, get ballOut() { return ballOut; }, get firstHit() { return firstHit; },
    ball() { const p = ballBody.translation(), v = ballBody.linvel(); return { p: W([p.x, p.y, p.z]), v: [v.x, v.y, v.z] }; },
    transform(k) { const b = bodies[k], p = b.translation(), r = b.rotation(); return { p: { x: p.x + O[0], y: p.y + O[1], z: p.z + O[2] }, q: r }; },
    velocity(k) { return bodies[k].linvel(); },
    released, events,
    free() { queue.free(); world.free(); },
  };
}
