// The bottle's burst test: the sealing head's motion and the water's pressure in it, at a time of the bake's run. One
// source for the bake (tools/glass/bottle-run.mjs: the head as a moving collider, the bottle raised with it), the page
// (bottle.js: the head and the bottle drawn there, the pressure for the gauge) and the check (scenes/glass/bottle.ts).
//
// The test is ISO 7458's Method B (Glass containers - Internal pressure resistance - Test methods, 1984, section 3.2: the
// edition read; 2004's is current): the container held so that it hangs by its finish, a resilient seal between its sealing
// surface and the pressure head, filled with water within 5 C of the room, the pressure raised at 10 +- 2 bar/s
// (1 +- 0.2 MPa/s) until it breaks. Here the crosshead lowers the head at vDown from approach above until its gasket meets
// the finish's top (tTouch) and presses on at vSeat until the gasket is squeezed by its seat (tSeat); the jaws close under
// the finish's bead over tJaw (tClosed); the head rises by hang at a steady speed over tLift, the bottle hanging from its
// finish (tLifted); after a pause the pump starts (tPump) and raises the pressure at rate until the wall bursts (tHit: the
// hoop stress p r / t at the glass's strength). The head holds from then on, the finish and the neck in its jaws; the
// water's pressure falls as e^(-t / tau) once the wall has gone (tau = 4 R / c, as daedala/solvers/glass-bottle's).
//   headAt(h, t) -> { y (world height of the head body's underside, the gasket's top), gasket (the gasket's thickness then),
//                     jaw (0 open, 1 closed), lift (how far the bottle has been raised) }
//   pressureAt(h, t) -> Pa (gauge: 0 before the pump starts)
//   insideHead(h, t, p) -> how far a world point is inside the head's steel or its gasket (m; outside, minus about how far
//                     from it); the shapes in h.shape, in the head's frame: y up from the body's underside, the jaws
//                     sliding along x
const clamp01 = x => Math.min(Math.max(x, 0), 1), smooth = x => { const s = clamp01(x); return s * s * (3 - 2 * s); };

export function headAt(h, t) {
  const touch = h.ySeat + h.gasket.seat;
  let y = h.ySeat, gasket = h.gasket.t - h.gasket.seat;
  if (t < h.tTouch) { y = touch + (h.tTouch - t) * h.vDown; gasket = h.gasket.t; }
  else if (t < h.tSeat) { y = touch - (t - h.tTouch) * h.vSeat; gasket = h.gasket.t - (touch - y); }
  const lift = h.hang * clamp01((t - h.tClosed) / h.tLift);
  return { y: y + lift, gasket, jaw: smooth((t - h.tSeat) / h.tJaw), lift };
}

export function pressureAt(h, t) {
  if (!(t >= h.tPump)) return 0;
  if (t < h.tHit) return h.rate * (t - h.tPump);
  return h.pBurst * Math.exp(-(t - h.tHit) / h.tau);
}

export function insideHead(h, t, p) {
  const s = h.shape, at = headAt(h, t), x = p[0] - h.axis[0], y = p[1] - at.y, z = p[2] - h.axis[1], r = Math.hypot(x, z);
  // (a solid of revolution between radii and heights: how far inside it, the least distance to its faces; outside, minus
  // the distance to it, in the plane through the axis)
  const ring = (r0, r1, y0, y1, rr = r) => { const dr = Math.max(r0 - rr, rr - r1), dy = Math.max(y0 - y, y - y1); return dr <= 0 && dy <= 0 ? Math.min(-dr, -dy) : -Math.hypot(Math.max(dr, 0), Math.max(dy, 0)); };
  let d = Math.max(
    ring(0, s.R, 0, s.body),                                        // the body
    ring(0, s.stem.r, s.body, s.body + s.stem.h),                   // the stem up to the crosshead
    ring(s.gasket.port, s.gasket.r, -at.gasket, 0),                 // the gasket
    ring(s.skirt.rIn, s.R, -s.carrier.bottom, 0),                   // the skirt
    ring(s.carrier.rIn, s.R, -s.carrier.bottom, -s.jaws.bottom),    // the jaws' carrier, under them
  );
  // the jaws: two halves either side of x = 0, each slid out along x by open (1 - jaw) from closed
  const off = s.jaws.open * (1 - at.jaw);
  for (const side of [1, -1]) {
    const xs = side * x - off, e = ring(s.jaws.r, s.jaws.out, -s.jaws.bottom, -s.jaws.top, Math.hypot(xs, z));
    d = Math.max(d, xs >= 0 ? Math.min(xs, e) : -Math.hypot(xs, Math.max(0, -e)));
  }
  return d;
}
