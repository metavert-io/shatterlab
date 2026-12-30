// Stills of a glass station at given times, side by side: node tools/glass/strip.mjs <url> <out.png> <t1,t2,...> [cols]
// (each frame rendered by the preview page at that sim time; composed with ImageMagick)
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(new URL('../../package.json', import.meta.url).pathname)('playwright');
const [url, out, times, cols = '0', size = '960x720', label = ''] = process.argv.slice(2);
const [w, h] = size.split('x').map(Number);
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: w, height: h } });
p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('[' + m.type() + ']', m.text().slice(0, 300)); });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 400)));
await p.goto(url);
await p.waitForFunction(() => window.__glass?.ready === true || window.__daedalaReady?.error, null, { timeout: 120000 });
const err = await p.evaluate(() => window.__daedalaReady?.error); if (err) { console.log('error', err); process.exit(1); }
const dir = out.replace(/\.png$/, '') + '-frames'; mkdirSync(dir, { recursive: true });
const files = [];
for (const [k, ts] of times.split(',').entries()) {
  await p.evaluate(v => window.__glass.setT(v), +ts);
  await p.waitForTimeout(700);
  const f = `${dir}/${String(k).padStart(2, '0')}.png`; await p.screenshot({ path: f }); files.push(f);
  const st = await p.evaluate(() => ({ ms: window.__glass.ms, ...window.__glass.stats() }));
  console.log(ts, JSON.stringify(st));
}
await b.close();
const n = files.length, c = +cols || n;
const labelled = files.map((f, k) => { const o = f.replace('.png', '-l.png'); const ts = +times.split(',')[k]; execFileSync('magick', [f, '-font', '/System/Library/Fonts/Supplemental/Arial.ttf', '-gravity', 'NorthWest', '-fill', '#e8e8e8', '-pointsize', '22', '-annotate', '+14+12', `${label}t = ${(ts * 1e3).toFixed(3)} ms${process.env.T0 ? '  (' + ((ts - +process.env.T0) * 1e6).toFixed(0) + ' us after contact)' : ''}`, o]); return o; });
execFileSync('magick', ['montage', ...labelled, '-tile', `${c}x`, '-geometry', '+2+2', '-background', '#000', out]);
console.log('wrote', out);
