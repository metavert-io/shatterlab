// The files the lab needs before it opens, fetched side by side while the stations are built one after the other: each
// station asks for its own files only when its turn comes, and by then they are here.
//
//   const a = createAhead({ fetch: window.fetch.bind(window), base: document.baseURI, onChange });
//   window.fetch = a.fetch;  a.ahead([[path, bytes], ...]);   a.loaded, a.expected: bytes; a.quiet: s since the last byte
//
// In the list's order, `side` at a time. A file on the list is handed over once, to the first who asks for it; asked for
// again, or not on the list, it is fetched as asked. One that breaks off, or a line on which nothing at all comes for
// `patience` seconds, is tried again, `tries` times in all; then its path is in a.missing and who asks for it gets the error.
export function createAhead({ fetch, base, onChange = () => {}, side = 12, tries = 3, patience = 25, pause = 1000 }) {
  const early = new Map(), under = new Set();
  let watch = null;
  const out = {
    loaded: 0, expected: 0, quiet: 0, missing: [],
    async ahead(files) {
      const list = files.map(([path, bytes]) => { const url = new URL(path, base).href, e = { p: null, start: () => (e.p ??= get(path, url, bytes)) }; early.set(url, e); out.expected += bytes; return e; });
      // (seconds counted by the ticks that come, not by the clock: while the page is busy building there are none, and the
      // line is not blamed for it)
      watch ??= setInterval(() => { if (!under.size) return; out.quiet++; if (out.quiet >= patience) { out.quiet = 0; for (const c of [...under]) c.abort(); } onChange(); }, 1000);
      let k = 0;
      await Promise.all(Array.from({ length: side }, async () => { while (k < list.length) await list[k++].start().catch(() => {}); }));
      clearInterval(watch); watch = null; out.quiet = 0; onChange();
    },
    async fetch(input, init) {
      const method = init?.method ?? input?.method ?? 'GET', url = new URL(input?.url ?? input, base).href, e = method === 'GET' ? early.get(url) : null;
      if (!e) return fetch(input, init);
      early.delete(url); return e.start();
    },
  };
  async function get(path, url, bytes) {
    for (let k = 1; ; k++) {
      let counted = 0;
      const count = n => { counted += n; out.loaded += n; onChange(); }, stop = new AbortController();
      under.add(stop);
      try {
        const r = await fetch(url, { signal: stop.signal });
        out.quiet = 0;
        if (r.status >= 400 && r.status < 500) { count(bytes); out.missing.push(path); onChange(); return r; }   // (not there: asking again will not help)
        if (!r.ok || !r.body) throw new Error(`${path}: ${r.status}`);
        let buf = new Uint8Array(bytes), n = 0;
        for (const reader = r.body.getReader(); ;) {
          const { done, value } = await reader.read(); if (done) break;
          if (n + value.length > buf.length) { const b = new Uint8Array(Math.max(buf.length * 2, n + value.length)); b.set(buf.subarray(0, n)); buf = b; }   // (larger than the list says)
          buf.set(value, n); n += value.length; out.quiet = 0; count(value.length);
        }
        if (n !== bytes) count(bytes - n);   // (the bar's share stays right whatever the list says)
        return new Response(n === buf.length ? buf : buf.subarray(0, n), { headers: { 'content-type': r.headers.get('content-type') ?? '' } });
      } catch (e) {
        if (k >= tries) { count(bytes - counted); out.missing.push(path); onChange(); throw new Error(`${path} did not arrive (${e.message})`); }
        count(-counted);
      } finally { under.delete(stop); }
      await new Promise(r => setTimeout(r, pause * k));
    }
  }
  return out;
}
