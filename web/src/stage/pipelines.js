// Draws made first only for the pipelines they need. three.js asks for a pipeline the moment a frame first draws with it,
// and the browser then makes one after the other while the frame waits: seven hundred of them, twenty seconds. Asked for in
// the background instead, the browser makes many at a time. three.js leaves out what has no pipeline yet, so what is drawn
// in here is incomplete: draw it again after.
//   await pipelinesOf(renderer, () => { ...the frames... })   -> how many were made
export async function pipelinesOf(renderer, draw) {
  const backend = renderer.backend, make = backend.createRenderPipeline, own = Object.hasOwn(backend, 'createRenderPipeline'), made = [];
  backend.createRenderPipeline = function (object, promises) { return make.call(this, object, promises ?? made); };
  try { await draw(); } finally { if (own) backend.createRenderPipeline = make; else delete backend.createRenderPipeline; }
  await Promise.all(made);
  return made.length;
}

// everything asked of the card so far is done
export const cardDone = renderer => renderer.backend.device.queue.onSubmittedWorkDone();
