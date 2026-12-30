// SOLIDS: each station's preview page in Chrome (WebGPU): no console errors, and the longest frame while it plays (a stall
// over 100 ms fails the gate). Needs the dev server on port 4486: PORT=4486 DAEDALA_DIR=... npx vite web
//   node tools/solids/page-check.mjs [--live] [stations...]
import { chromium } from 'playwright';
const args = process.argv.slice(2), live = args.includes('--live'), ids = args.filter(a => !a.startsWith('--'));
const S = ids.length ? ids : ['concrete', 'plate', 'ice', 'wood-side', 'wood-end', 'brick'];
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
let bad = 0;
for (const id of S) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } }), errors = [];
  page.on('console', m => { if (m.type() === 'error' || (m.type() === 'warning' && !/DevTools/.test(m.text()))) errors.push(m.type() + ': ' + m.text().slice(0, 200)); });
  page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
  const q = (live ? `station=${id}&live&near&slow=${process.env.SLOW ?? 0.002}` : `station=${id}&rate=0.01`) + (process.env.QUERY ? `&${process.env.QUERY}` : '');
  await page.goto(`http://127.0.0.1:4486/src/solids/preview.html?${q}`);
  await page.waitForFunction(() => window.__solids?.ready, null, { timeout: 120000 }).catch(e => errors.push('not ready: ' + e.message.slice(0, 100)));
  // frame times as the page sees them (requestAnimationFrame gaps) over a few seconds
  await page.evaluate(n => { window.__frames = n; }, +(process.env.FRAMES ?? 300));
  const gaps = await page.evaluate(() => new Promise(res => { const g = []; let last = performance.now(); const f = now => { g.push(now - last); last = now; if (g.length < +(window.__frames ?? 300)) requestAnimationFrame(f); else res(g); }; requestAnimationFrame(f); }));
  const st = await page.evaluate(() => ({ t: window.__solids?.t, worst: window.__solids?.worst, stats: window.__solids?.stats?.() }));
  const worstGap = Math.max(...gaps.slice(2));
  console.log(JSON.stringify({ id, mode: live ? 'live' : 'baked', errors, worstGapMs: +worstGap.toFixed(1), medianGapMs: +gaps.sort((a, b) => a - b)[gaps.length >> 1].toFixed(1), p95GapMs: +gaps[Math.floor(gaps.length * 0.95)].toFixed(1), worstPoseMs: st.worst, t: st.t, stats: st.stats }));
  if (errors.length || worstGap > 100) bad++;
  await page.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
