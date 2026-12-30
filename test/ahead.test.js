// The first load, fetched side by side: each file once and whole, the rest as asked; and the list names files that are there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createAhead } from '../web/src/stage/ahead.js';

const base = 'http://x/lab/', bytesOf = { 'data/a': [1, 2, 3], 'data/b': [4, 5, 6, 7, 8], 'data/c': [9] };
const network = () => {
  const asked = [], f = async (input, init) => { const url = String(input?.url ?? input), k = new URL(url, base).href.slice(base.length); asked.push(k + (init?.method ? ' ' + init.method : '')); return bytesOf[k] ? new Response(Uint8Array.from(bytesOf[k]), { headers: { 'content-type': 'application/json' } }) : new Response('', { status: 404 }); };
  return { asked, f };
};
const read = async r => [...new Uint8Array(await r.arrayBuffer())];

test('a listed file is fetched once, whole whatever size the list gives, and handed to the first who asks', async () => {
  const net = network(), a = createAhead({ fetch: net.f, base, side: 2 });
  await a.ahead([['data/a', 3], ['data/b', 2], ['data/c', 4]]);
  assert.deepEqual(net.asked.sort(), ['data/a', 'data/b', 'data/c']); assert.equal(a.loaded, 9); assert.equal(a.expected, 9);
  const r = await a.fetch('data/a'); assert.equal(r.headers.get('content-type'), 'application/json'); assert.deepEqual(await read(r), [1, 2, 3]);
  assert.deepEqual(await read(await a.fetch(new Request(base + 'data/b'))), [4, 5, 6, 7, 8]); assert.deepEqual(await read(await a.fetch('./data/c')), [9]);
  assert.equal(net.asked.length, 3);
  assert.deepEqual(await read(await a.fetch('data/a')), [1, 2, 3]); assert.equal(net.asked.length, 4);
});
test('one asked for before its turn comes at once, one that is not there answers so and is named, a HEAD goes through', async () => {
  const net = network(), a = createAhead({ fetch: net.f, base, side: 1 });
  const all = a.ahead([['data/none', 10], ['data/a', 3], ['data/b', 5]]);
  assert.deepEqual(await read(await a.fetch('data/b')), [4, 5, 6, 7, 8]);
  await all; assert.equal(a.loaded, a.expected); assert.deepEqual(a.missing, ['data/none']);
  assert.equal((await a.fetch('data/none')).status, 404); assert.equal(net.asked.filter(x => x === 'data/none').length, 1);
  assert.equal((await a.fetch('data/a', { method: 'HEAD' })).status, 200); assert.ok(net.asked.includes('data/a HEAD'));
});
test('no more than `side` are under way at a time, in the order of the list', async () => {
  let now = 0, most = 0; const order = [];
  const a = createAhead({ base, side: 3, fetch: async url => { order.push(url.slice(-1)); most = Math.max(most, ++now); await new Promise(r => setTimeout(r, 2)); now--; return new Response(new Uint8Array(1)); } });
  await a.ahead([...'abcdefgh'].map(k => ['data/' + k, 1]));
  assert.equal(most, 3); assert.equal(order.join(''), 'abcdefgh');
});
test('one that breaks off is tried again; one that never comes is named, and who asks gets the error', async () => {
  let n = 0;
  const f = async url => {
    if (url.endsWith('gone')) throw new TypeError('Failed to fetch');
    if (++n === 1) return new Response(new ReadableStream({ start(c) { c.enqueue(Uint8Array.of(1, 2)); }, pull(c) { c.error(new Error('cut')); } }));
    return new Response(Uint8Array.of(1, 2, 3));
  };
  const a = createAhead({ fetch: f, base, pause: 1 });
  await a.ahead([['data/cut', 3], ['data/gone', 7]]);
  assert.equal(n, 2); assert.equal(a.loaded, 10); assert.deepEqual(a.missing, ['data/gone']);
  assert.deepEqual(await read(await a.fetch('data/cut')), [1, 2, 3]);
  await assert.rejects(a.fetch('data/gone'), /data\/gone did not arrive/);
});
test('a line that stands still is given up and asked again', { timeout: 20000 }, async () => {
  let n = 0;
  const f = (url, { signal }) => (++n > 1 ? Promise.resolve(new Response(Uint8Array.of(5))) : new Promise((_, no) => { signal.onabort = () => no(new Error('given up')); }));
  const a = createAhead({ fetch: f, base, patience: 1, pause: 1 });
  await a.ahead([['data/a', 1]]);
  assert.equal(n, 2); assert.deepEqual(a.missing, []);
});
test('a slow line is not given up while any byte comes, however long one file takes', { timeout: 20000 }, async () => {
  let n = 0;
  const f = async (url, { signal }) => { n++; let k = 0; return new Response(new ReadableStream({ async pull(c) { await new Promise(r => setTimeout(r, 600)); if (signal.aborted) return c.error(new Error('given up')); if (++k > 5) c.close(); else c.enqueue(Uint8Array.of(k)); } })); };
  const a = createAhead({ fetch: f, base, patience: 2, pause: 1 });
  await a.ahead([['data/a', 5]]);
  assert.equal(n, 1); assert.deepEqual(await read(await a.fetch('data/a')), [1, 2, 3, 4, 5]);
});
const root = new URL('../web/public/', import.meta.url), list = JSON.parse(readFileSync(new URL('../web/src/shared/first-load.json', import.meta.url)));
test('the list of the first load names files of the size they have', { skip: !existsSync(new URL('data/gauntlet/chain.json', root)) && 'the data is not here (npm run data)' }, () => {
  const off = list.filter(([f, n]) => !existsSync(new URL(f, root)) || statSync(new URL(f, root)).size !== n);
  assert.deepEqual(off, [], 'remake it: node tools/stage/first-load.mjs <the page\'s address>');
});
