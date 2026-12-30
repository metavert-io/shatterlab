// node tools/stage/balljumps.mjs <url>: the whole tour walked at 60 fps playback; every frame where the ball moves further than
// its speed allows (window.__shatter.ballJumps). Exit 1 if there is any.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const [url] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 960, height: 540 } });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 300)));
await p.goto(url); await p.waitForFunction(() => window.__shatter?.ready, null, { timeout: 240000 });
const J = await p.evaluate(() => window.__shatter.ballJumps(60));
const byShot = {}; for (const j of J) byShot[j.shot] = (byShot[j.shot] ?? 0) + 1;
console.log(`jumps: ${J.length}`, JSON.stringify(byShot));
for (const j of J.slice(0, 15)) console.log(JSON.stringify(j));
await b.close();
process.exit(J.length ? 1 : 0);
