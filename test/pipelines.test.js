// Frames drawn for their pipelines: every pipeline goes the background way and is waited for, and the renderer is as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pipelinesOf } from '../web/src/stage/pipelines.js';

test('pipelines asked for while drawing are made in the background and waited for; after, as before', async () => {
  const log = []; let done = 0;
  class Backend { createRenderPipeline(o, promises) { log.push([o, promises === null]); promises?.push(new Promise(r => setTimeout(() => { done++; r(); }, 5))); } }
  const renderer = { backend: new Backend() }, theirs = [];
  const n = await pipelinesOf(renderer, () => { renderer.backend.createRenderPipeline('a', null); renderer.backend.createRenderPipeline('b', null); renderer.backend.createRenderPipeline('c', theirs); });
  assert.equal(n, 2); assert.equal(theirs.length, 1); assert.ok(done >= 2); assert.deepEqual(log, [['a', false], ['b', false], ['c', false]]);
  renderer.backend.createRenderPipeline('d', null);
  assert.deepEqual(log.at(-1), ['d', true]); assert.ok(!Object.hasOwn(renderer.backend, 'createRenderPipeline'));
  await assert.rejects(pipelinesOf(renderer, () => { throw new Error('x'); }), /x/); assert.ok(!Object.hasOwn(renderer.backend, 'createRenderPipeline'));
});
