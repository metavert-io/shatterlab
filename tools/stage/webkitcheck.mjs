// node tools/stage/webkitcheck.mjs <url> <outdir>: load the page in Playwright's WebKit (the engine Safari uses; not Safari
// itself), report the WebGPU adapter and its features, the ready time, the compressed maps' formats, every shot's middle
// seeked to (a still each), five seconds of the tour played (rAF intervals), and every console error and page error
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
const { webkit } = createRequire(import.meta.url)('playwright');
const [url, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const b = await webkit.launch({ headless: true });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
p.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
p.on('pageerror', e => errors.push('[pageerror] ' + String(e).slice(0, 300) + ' @ ' + String(e.stack ?? '').slice(0, 900)));
const ua = await p.evaluate(() => navigator.userAgent);
// (navigator.gpu is a secure context's only: asked on the page's own origin, 127.0.0.1, not about:blank)
const gpuQ = () => p.evaluate(async () => {
  if (!navigator.gpu) return { ok: false, why: 'no navigator.gpu' };
  const a = await navigator.gpu.requestAdapter(); if (!a) return { ok: false, why: 'no adapter' };
  const info = a.info ?? {};
  return { ok: true, vendor: info.vendor, arch: info.architecture, features: [...a.features].sort(), maxTex: a.limits.maxTextureDimension2D, maxStorage: a.limits.maxStorageBufferBindingSize };
});
const t0 = Date.now(); await p.goto(url);
const gpu = await gpuQ(), rep = { webkit: b.version(), ua, gpu };
console.log('webkit', b.version(), JSON.stringify(gpu));
try {
  await p.waitForFunction(() => window.__shatter?.ready, null, { timeout: +(process.env.READY_MS ?? 300000) });
  rep.ready = (Date.now() - t0) / 1000; console.log('ready', rep.ready, 's');
  rep.ktx2 = await p.evaluate(() => window.__shatter.ktx2?.() ?? null);
  rep.backend = await p.evaluate(() => { const r = window.__shatter.renderer; return r?.backend?.isWebGPUBackend ? 'webgpu' : r?.backend?.isWebGLBackend ? 'webgl2 fallback' : 'unknown'; });
  console.log('backend', rep.backend, 'ktx2', JSON.stringify(rep.ktx2));
  const shots = await p.evaluate(() => window.__shatter.tour.map(t => ({ name: t.name, r: (t.start + t.end) / 2 })));
  rep.shots = [];
  for (const s of shots) {
    const n0 = errors.length;
    await p.evaluate(r => window.__shatter.seekTour(r), s.r);
    await p.waitForTimeout(700);
    const f = `${out}/wk-${s.name}.png`; await p.screenshot({ path: f });
    rep.shots.push({ ...s, errors: errors.length - n0 });
  }
  console.log('shots', rep.shots.length, 'with errors', rep.shots.filter(s => s.errors).map(s => s.name).join(',') || 'none');
  // five seconds of the tour from its start: the intervals between animation frames (headless WebKit's, not Safari's)
  rep.play = await p.evaluate(() => new Promise(res => { const S = window.__shatter, d = []; let last = 0; S.seekTour(0); S.playTour?.(); const t0 = performance.now(); const f = ts => { if (last) d.push(ts - last); last = ts; if (ts - t0 < 5000) requestAnimationFrame(f); else { S.pauseTour?.(); d.sort((a, b) => a - b); res({ n: d.length, median: d[d.length >> 1], p95: d[Math.floor(d.length * 0.95)], max: d[d.length - 1] }); } }; requestAnimationFrame(f); }));
  console.log('play', JSON.stringify(rep.play));
} catch (e) { rep.notReady = String(e).slice(0, 300); console.log('not ready:', rep.notReady); await p.screenshot({ path: `${out}/wk-fail.png` }); }
rep.errors = errors;
console.log('errors', errors.length, JSON.stringify([...new Set(errors)].slice(0, 10)));
writeFileSync(`${out}/webkit.json`, JSON.stringify(rep, null, 1));
await b.close();
