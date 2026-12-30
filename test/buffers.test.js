// A buffer whose mapping comes back empty is made again and written through the queue; any other is left as it is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sureBuffers } from '../web/src/stage/buffers.js';

globalThis.GPUBufferUsage ??= { COPY_DST: 8 };
const device = empty => {
  const made = [], written = [];
  return { made, written, queue: { writeBuffer: (b, at, data) => written.push([b, new Uint8Array(data.slice(0))]) }, createBuffer(d) {
    const b = { d: { ...d }, unmapped: 0, destroyed: false, map: new ArrayBuffer(empty.includes(made.length) ? 0 : d.size), getMappedRange() { return this.map; }, unmap() { this.unmapped++; }, destroy() { this.destroyed = true; } };
    made.push(b); return b;
  } };
};
const fill = (dev, n) => { const b = dev.createBuffer({ size: n, usage: 32, label: 'x', mappedAtCreation: true }); new Uint8Array(b.getMappedRange()).set(Uint8Array.from({ length: n }, (_, i) => i + 1)); b.unmap(); return b; };

test('a buffer that maps is the browser\'s own', () => {
  const dev = device([]), told = sureBuffers(dev), b = fill(dev, 8);
  assert.equal(b, dev.made[0]); assert.equal(b.unmapped, 1); assert.equal(told.refilled, 0); assert.equal(dev.written.length, 0);
  assert.deepEqual([...new Uint8Array(b.map)], [1, 2, 3, 4, 5, 6, 7, 8]);
});

test('an empty mapping: a second buffer gets the bytes through the queue', () => {
  const dev = device([0]), told = sureBuffers(dev), b = fill(dev, 8);
  assert.equal(told.refilled, 1); assert.ok(dev.made[0].destroyed); assert.equal(b, dev.made[1]);
  assert.equal(b.d.usage, 32 | 8); assert.ok(!b.d.mappedAtCreation);
  assert.equal(dev.written[0][0], b); assert.deepEqual([...dev.written[0][1]], [1, 2, 3, 4, 5, 6, 7, 8]);
});
