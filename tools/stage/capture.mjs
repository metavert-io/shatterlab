// Capture the page in headless Chromium (WebGPU on the Mac's GPU): stills and 60 fps strips of the tour, and a watch of the
// whole tour played at real time with every frame's interval kept (the frame budget, stalls over 100 ms, by shot).
//   node tools/stage/capture.mjs stills <url> <outdir> [r1,r2,...]       one PNG per playback time (default: mid-shot each)
//   node tools/stage/capture.mjs strip <url> <out.png> <r> [frames 8] [step 1/60]    frames at 60 fps, tiled two rows
//   node tools/stage/capture.mjs watch <url> <out.json> [seconds]        the tour played through: frame intervals by shot
//   node tools/stage/capture.mjs fire <url> <outdir> <station> <speed>   a live shot: frames as it runs, its timings
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const { chromium } = createRequire(new URL('../../package.json', import.meta.url).pathname)('playwright');
const [cmd, url, out, ...rest] = process.argv.slice(2);
const W = +(process.env.W || 1600), H = +(process.env.H || 900);
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage({ viewport: { width: W, height: H } });
const errors = [];
p.on('console', m => { if (m.type() === 'warning' && m.text().startsWith('[slow]')) console.log(m.text()); if (m.type() === 'error') { errors.push(m.text().slice(0, 300)); console.log('[error]', m.text().slice(0, 300)); } });
p.on('pageerror', e => { errors.push(String(e).slice(0, 300)); console.log('[pageerror]', String(e).slice(0, 400)); });
const t0 = Date.now();
await p.goto(url);
await p.waitForFunction(() => window.__shatter?.ready || window.__daedalaReady?.error, null, { timeout: 240000 });
const loadS = (Date.now() - t0) / 1000;
const info = await p.evaluate(() => { const s = window.__shatter; return { warmMs: s.warmMs, sounds: s.sounds, soundsMs: s.soundsMs, tour: s.tour, tourSeconds: s.tourSeconds, stations: s.stations, placeholders: s.placeholders }; });
console.log(`ready in ${loadS.toFixed(1)} s, warm ${info.warmMs} ms, tour ${info.tourSeconds} s, ${info.stations} stations (${info.placeholders} placeholders)`);
await new Promise(r => setTimeout(r, 1500));   // (the loading screen's fade)
const frames = n => p.evaluate(n => new Promise(r => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const seek = async r => { await p.evaluate(r => window.__shatter.seekTour(r), r); await frames(3); };

if (cmd === 'stills') {
  mkdirSync(out, { recursive: true });
  const rs = rest[0] ? rest[0].split(',').map(Number) : info.tour.map(s => (s.start + s.end) / 2);
  for (const r of rs) {
    await seek(r);
    const st = await p.evaluate(() => ({ shot: window.__shatter.shot, T: window.__shatter.T }));
    const f = `${out}/r${r.toFixed(2).padStart(6, '0')}-${st.shot}.png`;
    await p.screenshot({ path: f }); console.log(f, `T ${(st.T * 1000).toFixed(2)} ms`);
  }
} else if (cmd === 'strip') {
  // r: a playback time, or <shot>@<ms>: that shot at the run's time of its station's hit plus ms
  const r0 = /@/.test(rest[0]) ? await p.evaluate(([name, ms]) => { const S = window.__shatter, id = name === 'finale' ? null : name; const T = (id ? S.hits[id] : 0) + ms / 1000; return S.realAt(name, T); }, [rest[0].split('@')[0], +rest[0].split('@')[1]]) : +rest[0], n = +(rest[1] ?? 8), step = rest[2] ? eval(rest[2]) : 1 / 60, dir = out.replace(/\.png$/, '') + '-frames';
  mkdirSync(dir, { recursive: true });
  const files = [];
  for (let k = 0; k < n; k++) {
    await seek(r0 + k * step);
    const st = await p.evaluate(() => ({ T: window.__shatter.T, shot: window.__shatter.shot }));
    const f = `${dir}/f${k}.png`; await p.screenshot({ path: f }); files.push(f);
    console.log(`frame ${k}: r ${(r0 + k * step).toFixed(4)} T ${(st.T * 1000).toFixed(3)} ms ${st.shot}`);
  }
  execFileSync('magick', ['montage', ...files, '-tile', `${Math.ceil(n / 2)}x2`, '-geometry', `${Math.round(W / 2.5)}x${Math.round(H / 2.5)}+4+4`, '-background', '#111', out]);
  console.log('wrote', out);
} else if (cmd === 'watch') {
  const secs = +(rest[0] ?? info.tourSeconds + 1);
  await p.evaluate(() => {
    window.__iv = []; let last = performance.now();
    window.__long = [];
    const f = now => { const d = now - last, S = window.__shatter; window.__iv.push([d, S.shot, S.frameMs, S.poseMs]); if (d > 30) window.__long.push({ ms: +d.toFixed(1), shot: S.shot, r: +S.r.toFixed(3), T: +(S.T * 1000).toFixed(3), work: +(S.lastWork ?? 0).toFixed(1), prevWork: +(window.__pw ?? 0).toFixed(1) }); window.__pw = S.lastWork; last = now; requestAnimationFrame(f); };
    requestAnimationFrame(f);
  });
  const from = +(process.env.FROM || 0);
  await p.evaluate(r => { window.__shatter.seekTour(r); window.__shatter.playTour(); }, from);
  await new Promise(r => setTimeout(r, secs * 1000));
  const iv = await p.evaluate(() => window.__iv.slice(3)), long = await p.evaluate(() => window.__long), poses = await p.evaluate(() => window.__shatter.poseLog ?? []);
  console.log('long frames:', JSON.stringify(long));
  const by = new Map();
  for (const [d, shot, work, pose] of iv) { let a = by.get(shot); if (!a) by.set(shot, a = { d: [], w: [], pose: [] }); a.d.push(d); a.w.push(work); a.pose.push(pose); }
  const pct = (a, q) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
  const rows = [...by].map(([shot, a]) => ({ shot, frames: a.d.length, p50: +pct(a.d, 0.5).toFixed(1), p95: +pct(a.d, 0.95).toFixed(1), max: +Math.max(...a.d).toFixed(1), over16: a.d.filter(x => x > 16.7 * 1.5).length, workP95: +pct(a.w, 0.95).toFixed(2), poseP95: +pct(a.pose, 0.95).toFixed(2) }));
  const all = iv.map(x => x[0]);
  const res = { url, loadS, ...info, tour: undefined, frames: all.length, p50: +pct(all, 0.5).toFixed(2), p95: +pct(all, 0.95).toFixed(2), p99: +pct(all, 0.99).toFixed(2), max: +Math.max(...all).toFixed(1), stalls100: all.filter(x => x > 100).length, long, poses, byShot: rows, errors };
  writeFileSync(out, JSON.stringify(res, null, 1));
  console.table(rows); console.log(`all: ${all.length} frames, p50 ${res.p50} ms, p95 ${res.p95}, p99 ${res.p99}, max ${res.max}, over 100 ms: ${res.stalls100}`);
} else if (cmd === 'fire') {
  mkdirSync(out, { recursive: true });
  const [station, speed] = [rest[0], +(rest[1] ?? 40)];
  await p.evaluate(([s, v]) => { window.__shatter.setLiveSpeed(1 / 100); window.__shatter.fire({ station: s, diameter: 0.05, speed: v }); }, [station, speed]);
  const ms = [];
  for (let k = 0; k < 10; k++) {
    await frames(k < 4 ? 6 : 12);
    const st = await p.evaluate(() => ({ T: window.__shatter.T, liveMs: window.__shatter.liveMs, frameMs: window.__shatter.frameMs }));
    ms.push(st.liveMs);
    await p.screenshot({ path: `${out}/live-${station}-${k}.png` });
    console.log(`live ${station} frame ${k}: T ${(st.T * 1000).toFixed(2)} ms, solver ${st.liveMs.toFixed(2)} ms, frame work ${st.frameMs.toFixed(2)} ms`);
  }
  writeFileSync(`${out}/live-${station}.json`, JSON.stringify({ station, speed, liveMs: ms, errors }));
}
await b.close();
process.exit(errors.length ? 2 : 0);
