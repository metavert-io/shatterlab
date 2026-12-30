// node tools/stage/tourgate.mjs <url> [tag]: the gate. Plays the whole tour once at 1600x900 in headless Chromium (WebGPU)
// and times every frame. Prints one JSON line; exits 1 on any interval over 100 ms or any console or page error.
//
// The clock: the timestamp requestAnimationFrame passes its callback (the frame's begin time, on the display's vsync),
// not performance.now() inside the callback. performance.now() there measures when the main thread got round to the
// callback, which jitters by several ms on a loaded machine even when every frame is shown on time; the timestamp only
// moves on by more than one vsync when a frame was actually missed.
//
//   n          frames seen (intervals timed)
//   hz, vsync  the display's rate, from the median interval (60 Hz, 16.67 ms here)
//   expected   the frames the tour's span should take at that rate: (last timestamp - first) / vsync
//   dropped    expected - n (never below 0): the frames the tour did not show
//   long       intervals of 1.5 vsyncs or more (each one a frame or more missed); missedInLong: the frames they missed
//   over       intervals over 16.8 + 0.6 ms (the gate's "frames over 16.8 ms"; on this clock the same frames as long)
//   max        the longest interval (ms); over100: intervals over 100 ms (a fail)
//   worstShot  the shot with the most long intervals (or the longest one); by: n, long and max for every shot
//   worst      the ten longest intervals with the tour time and shot at each
//   load       the machine's load averages (1, 5, 15 min) before and after the run
//   wall       the run's wall time (s), against tour (the tour's length): the page's clock is real time, so these agree
//   others     other headless browsers drawing on the same GPU during the run (Playwright Chromium GPU processes, every 2 s):
//              samples, withOthers (samples that saw one or more), max. A shared machine's other pages take the GPU in
//              turns with this one; a run with others > 0 measures them too
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
const { chromium } = createRequire(import.meta.url)('playwright');
const [url, tag = ''] = process.argv.slice(2);
if (!url) { console.error('usage: node tools/stage/tourgate.mjs <url> [tag]'); process.exit(2); }
const load = () => { try { return execSync('sysctl -n vm.loadavg').toString().replace(/[{}]/g, '').trim().split(/\s+/).map(Number); } catch { return null; } };
const load0 = load();
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
// (other test browsers' GPU processes: Playwright's headless Chromium GPU helpers whose parent is not this run's browser)
const mine = b.process?.()?.pid, others = { samples: 0, withOthers: 0, max: 0 };
const sampleOthers = () => { try {
  const n = execSync('ps -Ao ppid=,command=').toString().split('\n').filter(l => /ms-playwright\/\S*\/chrome[^ ]*shell[^ ]* .*--type=gpu-process/.test(l) && +l.trim().split(/\s+/)[0] !== mine).length;
  others.samples++; if (n) others.withOthers++; others.max = Math.max(others.max, n);
} catch { /* ps unavailable: no count */ } };
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
p.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
p.on('pageerror', e => errors.push('[pageerror] ' + String(e).slice(0, 200)));
const t0 = Date.now(); await p.goto(url);
await p.waitForFunction(() => window.__shatter?.ready, null, { timeout: 240000 });
const ready = (Date.now() - t0) / 1000;
await new Promise(r => setTimeout(r, 1500));
const sampler = setInterval(sampleOthers, 2000); sampleOthers();
const out = await p.evaluate(() => new Promise(res => {
  const S = window.__shatter, rows = [];   // [interval ms, tour time, shot]
  let first = 0, last = 0, wall0 = 0;
  S.seekTour(0); S.playTour();
  const f = ts => {
    rows.push([ts - last, S.r, S.shot]); last = ts;
    if (S.r < S.tourSeconds - 0.05 && rows.length < 20000) requestAnimationFrame(f);
    else res({ rows, span: ts - first, wall: (performance.now() - wall0) / 1000, tour: S.tourSeconds });
  };
  // (the first timed interval starts a frame after the seek)
  requestAnimationFrame(ts => { first = last = ts; wall0 = performance.now(); requestAnimationFrame(f); });
}));
clearInterval(sampler);
const load1 = load();
await b.close();
const dts = out.rows.map(r => r[0]), sorted = [...dts].sort((a, b) => a - b), median = sorted[Math.floor(sorted.length / 2)];
const hz = Math.round(1000 / median), vsync = 1000 / hz, n = dts.length;
const expected = out.span / vsync, isLong = dt => dt >= 1.5 * vsync;
const by = {};
for (const [dt, , shot] of out.rows) {
  const s = (by[shot] ??= { n: 0, long: 0, max: 0 });
  s.n++; if (isLong(dt)) s.long++; s.max = +Math.max(s.max, dt).toFixed(1);
}
const worstShot = Object.entries(by).sort((a, b) => b[1].long - a[1].long || b[1].max - a[1].max)[0];
const res = {
  tag, ready, load: [load0, load1], hz, vsync: +vsync.toFixed(3), n, expected: +expected.toFixed(1), dropped: Math.max(0, Math.round(expected) - n),
  long: dts.filter(isLong).length, missedInLong: dts.filter(isLong).reduce((a, dt) => a + Math.round(dt / vsync) - 1, 0),
  over: dts.filter(x => x > 16.8 + 0.6).length, max: +Math.max(...dts).toFixed(1), over100: dts.filter(x => x > 100).length,
  worstShot: worstShot ? { shot: worstShot[0], ...worstShot[1] } : null,
  worst: out.rows.map(([dt, r, shot]) => ({ dt: +dt.toFixed(1), r: +r.toFixed(2), shot })).sort((a, b) => b.dt - a.dt).slice(0, 10),
  wall: +out.wall.toFixed(2), tour: out.tour, others, by, errors,
};
console.log(JSON.stringify(res));
process.exit(res.over100 || errors.length ? 1 : 0);
