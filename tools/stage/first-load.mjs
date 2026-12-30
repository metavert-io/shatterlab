// node tools/stage/first-load.mjs [url]   write web/src/shared/first-load.json, the files the page fetches before it opens
// (web/src/stage/ahead.js), by opening it with ?noahead and noting what it asks for. After a bake changed the data; the
// page must be served (npm run dev), its data from web/public.
import { createRequire } from 'node:module';
import { existsSync, statSync, writeFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const page = new URL(process.argv[2] ?? 'http://127.0.0.1:4493/'), pub = new URL('../../web/public/', import.meta.url), names = [];
page.searchParams.set('noahead', '');
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] }), p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('response', r => {
  const u = new URL(r.url()), k = u.pathname.slice(new URL('.', page).pathname.length);
  if (r.request().method() === 'GET' && r.ok() && u.origin === page.origin && /^(data\/|assets\/.*\.(ktx2|hdr)$)/.test(k) && !names.includes(k) && existsSync(new URL(k, pub))) names.push(k);
});
await p.goto(page.href); await p.waitForFunction(() => window.__shatter?.ready, null, { timeout: 300000 }); await b.close();
const list = names.map(k => [k, statSync(new URL(k, pub)).size]);
writeFileSync(new URL('../../web/src/shared/first-load.json', import.meta.url), '[\n' + list.map(x => '  ' + JSON.stringify(x)).join(',\n') + '\n]\n');
console.log(`${list.length} files, ${(list.reduce((a, x) => a + x[1], 0) / 1e6).toFixed(1)} MB`);
