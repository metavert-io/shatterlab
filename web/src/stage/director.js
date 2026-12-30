// The slow-motion director: the tour as a film of shots. Each shot maps playback time (real s) to the run's time (sim s,
// from the firing) through a speed profile, the run's seconds per real second, from 1 down to 1/1000 and eased in log
// space, so a shot slows into its impact and out again; and it moves its camera (push, orbit, track, crane, a bullet-time
// orbit round the ball). Everything is a pure function of playback time: scrub it either way and the same frame comes back.
// The camera's frame rate is the playback's 60 fps over the speed: 1/100 is 6,000 fps.
//
//   const tour = createTour({ lab, chain, ballAt, hitTimes })
//   tour.at(r) -> { T, speed, eye, look, fov, shot, caption }    tour.duration (real s), tour.shots [{ name, start, end }]
const DEG = Math.PI / 180;
const clamp01 = x => Math.min(1, Math.max(0, x));
const smooth = x => { const u = clamp01(x); return u * u * (3 - 2 * u); };
const lerp = (a, b, t) => a + (b - a) * t;
const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const around = (az, el, d) => [Math.sin(az * DEG) * Math.cos(el * DEG) * d, Math.sin(el * DEG) * d, Math.cos(az * DEG) * Math.cos(el * DEG) * d];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

// a shot's clock: keys [[T, speed], ...] (sim s, sim s per real s), the speed eased between keys in log space; tabulated
// as real time against sim time so both ways are a lookup
function shotClock(T0, T1, keys) {
  const n = 1200, S = new Float64Array(n + 1), Rr = new Float64Array(n + 1);
  const ks = keys.length ? keys : [[T0, 1]];
  const speedAt = T => {
    if (T <= ks[0][0]) return ks[0][1];
    for (let i = 1; i < ks.length; i++) if (T <= ks[i][0]) { const u = smooth((T - ks[i - 1][0]) / Math.max(ks[i][0] - ks[i - 1][0], 1e-9)); return Math.exp(lerp(Math.log(ks[i - 1][1]), Math.log(ks[i][1]), u)); }
    return ks[ks.length - 1][1];
  };
  for (let i = 0; i <= n; i++) {
    S[i] = T0 + (T1 - T0) * i / n;
    if (i) { const h = S[i] - S[i - 1]; Rr[i] = Rr[i - 1] + h / 6 * (1 / speedAt(S[i - 1]) + 4 / speedAt(S[i - 1] + h / 2) + 1 / speedAt(S[i])); }
  }
  const find = (A, x) => { let a = 0, b = A.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (A[m] <= x) a = m; else b = m; } return a; };
  return {
    real: Rr[n], speedAt,
    simAt(r) { if (r <= 0) return T0; if (r >= Rr[n]) return T1; const i = find(Rr, r), u = (r - Rr[i]) / (Rr[i + 1] - Rr[i]); return S[i] + (S[i + 1] - S[i]) * u; },
    realAt(T) { if (T <= T0) return 0; if (T >= T1) return Rr[n]; const i = find(S, T), u = (T - S[i]) / (S[i + 1] - S[i]); return Rr[i] + (Rr[i + 1] - Rr[i]) * u; },
  };
}

export function createTour({ lab, chain, ballAt, hitTimes, solverOf }) {
  // (the line's stations; ALL with the set pieces off the line)
  const ALL = lab.stations, S = ALL.filter(s => !s.set), first = S[0].centre, last = S[S.length - 1].centre;
  const mid = [(first[0] + last[0]) / 2, 1.0, 0];
  const shots = [];
  const push = s => { s.start = shots.length ? shots[shots.length - 1].end : 0; s.end = s.start + s.clock.real + (s.hold ?? 0); shots.push(s); };
  // (a station the ball went past without touching gets no shot of its own). The run's stations, then the single shots
  // (the cannon fired again at each alone), each on the timeline after the run
  const reached = chain.stations.filter(r => r.reached && hitTimes[r.id] !== undefined && !r.single && !r.set);
  const singles = chain.stations.filter(r => r.reached && hitTimes[r.id] !== undefined && r.single && !r.set).sort((a, b) => a.tIn - b.tIn);
  // (the bullet-time run ends a quarter of a second after the last hit: a ball that stopped in a target has its stop
  // reported only at the end of that station's run)
  const lastHit = Math.max(0, ...reached.map(r => hitTimes[r.id]));
  const tBallEnd = Math.min(chain.end, Math.max(...reached.map(r => r.tIn + (r.ballOut?.t ?? r.duration))) + 0.15, lastHit + 0.25);

  // the opening: the lab before the shot, the clock held at 0
  // (a crane down from the lab's upstream corner: the set pieces' bays beside the cannon, the line, the wreck's gantry at its
  // far end, then in onto the line)
  push({ name: 'open', kind: 'establish', clock: shotClock(0, 0, [[0, 1]]), hold: 4.4,
    cam: u => { const w = smooth(Math.min(1, u * 1.15)); return { eye: lerp3([-10.0, 5.0, 9.6], [mid[0] - 1.6, 2.2, 9.2], w), look: lerp3([0.5, 0.6, -1.2], [mid[0] - 0.6, 1.0, 0], w), fov: 52 + (36 - 52) * w }; },
    caption: { title: 'Shatterlab', line: `One ${lab.ball.diameter * 1000} mm steel ball, ${S.length} targets, each breaking the way it really does, and ${chain.stations.filter(r => r.set && r.reached).length} set pieces beside the line`, kicker: 'a materials lab' } });
  // the cannon fires
  const tFirst = reached.length ? reached[0].tIn : 0.02;
  push({ name: 'fire', kind: 'fire', clock: shotClock(0, Math.min(tFirst, 0.012), [[0, 1 / 500], [0.004, 1 / 500], [0.012, 1 / 60]]),
    cam: (u, T) => { const b = ballAt(T)?.p ?? lab.cannon.muzzle; return { eye: lerp3([-0.9, 1.45, 1.15], [-0.4, 1.4, 1.05], smooth(u)), look: lerp3([-0.1, lab.cannon.muzzle[1], 0], [b[0] * 0.5, b[1], 0], smooth(u)), fov: 30 }; },
    caption: { title: 'Air cannon', line: `${lab.ball.diameter * 1000} mm steel ball, ${lab.ball.mass.toFixed(2)} kg, ${chain.speed} m/s at the muzzle`, kicker: 'fired' } });

  // one shot per station the ball reached: slow into the impact, slowest through it, out again as the pieces fly
  const kinds = ['push', 'orbit', 'track', 'crane'];
  const stationShot = (r, i, single) => {
    const st = ALL.find(s => s.id === r.id), tHit = hitTimes[r.id] ?? r.tIn + 0.005;
    const glass = st.material.includes('glass'), span = glass ? 0.05 : 0.06;
    const T0 = tHit - 0.0015, T1 = tHit + span;
    const keys = [[T0, 1 / 400], [tHit - 0.0004, 1 / 1000], [tHit + (glass ? 0.0014 : 0.001), 1 / 1000], [tHit + 0.006, 1 / 100], [tHit + 0.02, 1 / 60], [T1, 1 / 20]];
    const sh = st.shot, kind = i === 0 && !single ? 'hook' : kinds[i % kinds.length], az0 = sh.azimuth * (i % 2 ? -1 : 1), d = sh.distance, look0 = sh.look;
    // the first impact is the hook: a long lens (21 degrees) from a metre and a half, the pane filling the frame at a slight
    // angle so the crack fronts race across it, focused on the impact, the frame and the backlights soft behind
    const imp = st.impact ?? look0;
    push({ name: st.id, station: st.id, kind, clock: shotClock(T0, T1, keys),
      lens: kind === 'hook' ? { range: 0.22, bokeh: 2.2 } : { range: 0.45, bokeh: 1.4 },
      cam: u => {
        const look = [look0[0], look0[1], look0[2]];
        // (a pane faces along the line: the hook films its struck face from upstream, 26 degrees off its normal and clear
        // of the ball's path, the softboxes down the line behind it)
        if (kind === 'hook') { const L2 = [imp[0], imp[1] + 0.01, imp[2]]; return { eye: add(L2, around(-64, 4, lerp(1.6, 1.44, smooth(u)))), look: L2, fov: 21 }; }
        if (kind === 'push') return { eye: add(look, around(az0, sh.elevation, d * lerp(1.3, 0.85, smooth(u)))), look, fov: sh.fov };
        if (kind === 'orbit') return { eye: add(look, around(az0 + lerp(-14, 22, u), sh.elevation + 4, d)), look, fov: sh.fov };
        if (kind === 'track') return { eye: add(add(look, [lerp(-0.35, 0.35, smooth(u)), 0, 0]), around(az0 * 0.6, sh.elevation, d * 1.05)), look: add(look, [lerp(-0.12, 0.18, smooth(u)), 0, 0]), fov: sh.fov };
        return { eye: add(look, around(az0, lerp(-4, 22, smooth(u)), d * 1.05)), look, fov: sh.fov };
      },
      caption: { title: st.label, line: solverOf(st.id), kicker: single ? `single shot · fired again at ${r.speedIn.toFixed(0)} m/s → ${r.ballOut?.stopped ? 'stopped' : 'out ' + r.speedOut.toFixed(1) + ' m/s'}` : `target ${st.order} · in ${r.speedIn.toFixed(1)} m/s → ${r.ballOut?.stopped ? 'stopped in it' : 'out ' + r.speedOut.toFixed(1) + ' m/s'}` } });
  };
  reached.forEach((r, i) => stationShot(r, i, false));
  singles.forEach((r, i) => stationShot(r, reached.length + i, true));

  // the set pieces (BONDS's, off the line), each over its own window: the presses in real time at the ram's speed (a shop
  // press, 10 mm/s; the can slowed through its peak), racking slowed, the beam's blow and the tears slowed through the blow; the wreck after the finale
  const setRows = chain.stations.filter(r => r.reached && r.set).sort((a, b) => a.tIn - b.tIn);
  // (a press with a peak (its tHit: the can's, the peak load's time as played): real time down the approach, slowing to
  // 1/8 as the platen meets it, held there through the peak and the first folds (the wall goes in about a video frame at
  // real speed), back to real time for the crush. BONDS's figures: contact at 0.600 s, the peak 0.615 s)
  const pressKeys = (T0, tH) => [[T0, 1], [T0 + Math.max(0.01, tH - 0.055), 1], [T0 + Math.max(0.02, tH - 0.015), 1 / 8], [T0 + tH + 0.135, 1 / 8], [T0 + tH + 0.385, 1]];
  const setShot = r => {
    // (the bottle's shot ends 0.3 s after the burst: the pieces out and the water on the tray, not its whole second of
    // settling; and opens 0.18 s before it, the head seated and the pressure near its peak (the gauge draws the whole ramp
    // from the pump's start): the seconds of the head coming down and the pump's ramp are not played)
    const st = ALL.find(s => s.id === r.id), k = st.set.kind, sh = st.shot, tB = r.tHit ?? 0.18, Tb = r.tIn + tB;
    const T0 = k === 'bottle' ? r.tIn + Math.max(0, tB - 0.18) : r.tIn;
    const T1 = k === 'bottle' ? Math.min(r.tIn + r.duration, Tb + 0.3) : r.tIn + r.duration;
    // (the bottle: half speed into the burst, 1/250 through it (its tHit, the burst's time in the bake), the pieces and
    // the water out at 1/100, then 1/12)
    const keys = k === 'bottle' ? [[T0, 1 / 2], [Math.max(T0 + 0.01, Tb - 0.03), 1 / 12], [Math.max(T0 + 0.02, Tb - 0.004), 1 / 250], [Tb + 0.02, 1 / 100], [Tb + 0.12, 1 / 12], [T1, 1 / 4]] : k === 'press' ? (r.tHit != null ? pressKeys(T0, r.tHit) : [[T0, 1]]) : k === 'racking' ? [[T0, 1 / 10]] : k === 'wreck' ? [[T0, 1 / 3], [T0 + Math.max(0.01, (r.tHit ?? 0.03) - 0.03), 1 / 10], [T0 + (r.tHit ?? 0.03) + 0.25, 1 / 8], [T1, 1 / 3]]
      : [[T0, 1 / 60], [T0 + Math.min(0.02, r.duration * 0.3), 1 / 60], [T1, 1 / 12]];
    const speed = st.set.speed ?? 0.01;
    const kicker = k === 'bottle' ? 'the burst test · water pumped into a full bottle at 1 MPa/s' : k === 'press' ? `the Press · the ram at ${(speed * 1000).toFixed(0)} mm/s` : k === 'racking' ? 'racking · the top pushed 30 mm' : k === 'beam' ? 'a 20 kg weight at 8 m/s' : k === 'tear' ? 'torn by the ball at 20 m/s' : `a ${st.set.mass} kg ball on a ${st.set.line} m line${st.set.swing ? ` at ${st.set.swing} m/s` : ''}`;
    push({ name: st.id, station: st.id, kind: k, clock: shotClock(T0, T1, keys), hold: k === 'press' ? 1.0 : 0.6, lens: { range: k === 'wreck' ? 6 : 0.6, bokeh: k === 'wreck' ? 0.6 : 1.2 },
      // (the wreck: low and in front, the wall square on, so the upper wall tumbles toward the lens; a slow push in)
      cam: k === 'wreck' ? (u => { const L = add(sh.look, [0, lerp(0.05, -0.12, smooth(u)), 0]); return { eye: add(L, around(lerp(16, 9, smooth(u)), lerp(7, 3, smooth(u)), sh.distance * lerp(1.0, 0.86, smooth(u)))), look: L, fov: sh.fov }; })
        // (the bottle: the lens at the water's height, 2 degrees under the look, as a liquid is shot: from above it, the
        // water refracts the black drip tray behind and below it and reads as a dark column; level with it, the soft box
        // behind the press shows through it)
        : (u => ({ eye: add(sh.look, around(sh.azimuth + lerp(-6, 6, u), k === 'bottle' ? -2 : sh.elevation, sh.distance * lerp(1.06, 0.94, smooth(u)))), look: sh.look, fov: sh.fov })),
      caption: { title: st.label, line: solverOf(st.id), kicker } });
  };
  setRows.filter(r => r.kind !== 'wreck').forEach(setShot);

  // the finale: the whole Gauntlet again in one bullet-time orbit round the ball, slowing through every impact
  {
    const keys = [[0, 1 / 300]];
    for (const r of reached) { const h = hitTimes[r.id] ?? r.tIn; keys.push([Math.max(keys[keys.length - 1][0] + 1e-4, h - 0.003), 1 / 25], [h - 0.0004, 1 / 300], [h + 0.0008, 1 / 300], [h + 0.004, 1 / 25]); }
    keys.push([tBallEnd, 1 / 20]);
    const clock = shotClock(0, tBallEnd, keys.sort((a, b) => a[0] - b[0]));
    // the ball's place smoothed over a few milliseconds of the run, so the orbit's centre glides
    const centre = T => { let p = [0, 0, 0], w = 0; for (let k = -4; k <= 4; k++) { const b = ballAt(Math.max(0, Math.min(tBallEnd, T + k * 0.004)))?.p; if (!b) continue; const ww = 5 - Math.abs(k); p = add(p, b.map(x => x * ww)); w += ww; } return w ? p.map(x => x / w) : lab.cannon.muzzle; };
    push({ name: 'finale', kind: 'bullet', clock,
      // (the orbit swings across the camera side, upstream to downstream and back again: behind the line stand the
      // softboxes, and the stands are close either side of the ball's path)
      cam: (u, T) => { const c = centre(T), a = -78 * Math.cos(u * Math.PI * 2.5); return { eye: add(c, around(a, 12 + 8 * Math.sin(u * Math.PI * 2), 1.5)), look: c, fov: 38 }; },
      caption: { title: 'The Gauntlet', line: 'every target, one ball: momentum handed on from break to break', kicker: 'bullet time' } });
  }
  setRows.filter(r => r.kind === 'wreck').forEach(setShot);
  // the end: the whole lab as the last pieces settle
  {
    // (at the timeline's end, held: every target as it finished, the wreck's rubble settled; nothing runs, so the wide view
    // of the whole lab costs only its drawing)
    const T1 = chain.end;
    // (a crane back and up from beyond the wreck's rubble: the line, then the whole built lab with the set pieces' bays)
    push({ name: 'end', kind: 'reveal', clock: shotClock(T1, T1, [[T1, 1]]), hold: 4.5,
      cam: u => { const w = smooth(u); return { eye: lerp3([15.4, 3.2, 7.6], [16.0, 4.2, 8.6], w), look: lerp3([6.5, 0.7, -0.2], [2.0, 0.6, -0.6], w), fov: 46 + (49 - 46) * w }; },
      caption: { title: 'Running live in your browser', line: 'click Fire to break one yourself · made with Daedala', kicker: 'Shatterlab' } });
  }
  const duration = shots[shots.length - 1].end;
  function at(r) {
    const rr = Math.min(Math.max(r, 0), duration);
    let k = 0; while (k < shots.length - 1 && rr >= shots[k].end) k++;
    const sh = shots[k], local = rr - sh.start, T = sh.clock.simAt(local), held = local > sh.clock.real;
    const lens = sh.lens ?? { range: 25, bokeh: 0.6 };
    const u = clamp01(local / Math.max(sh.end - sh.start, 1e-6));
    const speed = held ? 0 : sh.clock.speedAt(T);
    const cam = sh.cam(u, T);
    return { T, speed, ...cam, lens, shot: k, name: sh.name, station: sh.station ?? null, caption: sh.caption, kind: sh.kind, progress: u, cut: local < 1 / 60 && k > 0 };
  }
  // the playback time at which a shot shows run time T (for captures that start at an impact)
  const realAt = (name, T) => { const sh = shots.find(x => x.name === name); return sh ? sh.start + sh.clock.realAt(T) : null; };
  return { at, duration, realAt, shots: shots.map(({ name, start, end, station, kind }) => ({ name, start, end, station, kind })) };
}

// the camera's numbers: frame rate at 60 fps playback, a camera's way of writing it
export function cameraRate(speed) {
  if (!(speed > 0)) return { fps: 0, text: 'HOLD', scale: '0×' };
  const fps = 60 / speed, nice = fps >= 100 ? Math.round(fps / (fps >= 10000 ? 1000 : fps >= 1000 ? 100 : 10)) * (fps >= 10000 ? 1000 : fps >= 1000 ? 100 : 10) : Math.round(fps);
  const inv = 1 / speed, scale = speed >= 0.999 ? '1×' : `1/${inv >= 100 ? Math.round(inv / 10) * 10 : Math.round(inv)}×`;
  return { fps, text: `${nice.toLocaleString('en-US')} fps`, scale };
}
