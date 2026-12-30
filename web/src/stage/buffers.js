// Buffers that arrive full even when the browser cannot map them. three fills a new buffer through its mapping
// (mappedAtCreation). WebKit, while the page loads its few thousand buffers, now and then hands back a mapping of 0 bytes
// (seen on a 9,840-byte buffer, the 2,346th; the device was not lost and no error was raised), three's copy into it throws
// a RangeError, and the page would stop there. Such a buffer is made again unmapped and written through the queue.
// sureBuffers(device): once, right after the renderer's init(); returns { refilled } (how many had to be).
export function sureBuffers(device) {
  const make = device.createBuffer.bind(device), told = { refilled: 0 };
  device.createBuffer = d => {
    if (!d.mappedAtCreation) return make(d);
    const { size, usage, label } = d, b = make(d), range = b.getMappedRange();
    if (range.byteLength >= size) { b.getMappedRange = () => range; return b; }
    b.destroy(); told.refilled++;
    const c = make({ size, label, usage: usage | GPUBufferUsage.COPY_DST }), bytes = new ArrayBuffer(size);
    c.getMappedRange = () => bytes; c.unmap = () => { device.queue.writeBuffer(c, 0, bytes); };
    return c;
  };
  return told;
}
