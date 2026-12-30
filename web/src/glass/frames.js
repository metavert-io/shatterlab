// A rigid-body bake's files (tools/glass/bake.mjs with Rapier: the pieces' kept frames, only where they moved) -> the
// pieces, the crack lines, and a player that poses any piece at any time (glass-rigid's shardTracks: interpolated between
// consecutive kept frames, held between a piece's records where it did not move).
import { shardTracks } from 'daedala/solvers/glass-shards';

const KINDS = ['radial', 'branch', 'ring', 'cone', 'dice'];

export async function loadRigid(dataUrl, meta) {
  const get = async f => { const r = await fetch(dataUrl + f); if (!r.ok) throw new Error(`${dataUrl}${f}: ${r.status}`); return r.arrayBuffer(); };
  const [Pb, Tb, Rb, Qb, Lb] = await Promise.all(['pieces.bin', 'times.bin', 'tracks.bin', 'poses.bin', 'lines.bin'].map(get));
  const P = new Float32Array(Pb), times = new Float32Array(Tb), TR = new Int32Array(Rb), PO = new Int16Array(Qb), L = new Float32Array(Lb);
  const pieces = []; let k = 1;
  for (let i = 0; i < P[0]; i++) {
    const n = P[k], pc = { born: P[k + 1], died: P[k + 2], held: !!P[k + 3], c: [P[k + 4], P[k + 5]] }; k += 6;
    pc.front = Array.from(P.subarray(k, k + 2 * n)); k += 2 * n; pc.back = Array.from(P.subarray(k, k + 2 * n)); k += 2 * n; pc.times = Array.from(P.subarray(k, k + n)); k += n;
    pieces.push(pc);
  }
  // tracks: per piece its records' frames, and their poses back to metres and unit quaternions
  const C = meta.centre, ks = 1 / meta.posScale, tracks = []; let r = 1, q = 0;
  for (let i = 0; i < TR[0]; i++) {
    const n = TR[r++], f = Array.from(TR.subarray(r, r + n)); r += n;
    const p = new Float32Array(n * 7);
    for (let j = 0; j < n; j++, q += 7) { for (let a = 0; a < 3; a++) p[j * 7 + a] = PO[q + a] * ks + C[a]; for (let a = 3; a < 7; a++) p[j * 7 + a] = PO[q + a] / 32767; }
    tracks.push({ f, p });
  }
  const lines = []; k = 0;
  while (k < L.length) { const n = L[k], l = { release: L[k + 1], kind: KINDS[L[k + 2]] }; k += 3; l.pts = Array.from(L.subarray(k, k + 3 * n)); k += 3 * n; lines.push(l); }
  for (const l of lines) if (l.kind === 'cone' && meta.cone) l.cone = { ...meta.cone, c: meta.impactLocal };
  return { meta, pieces, lines, player: shardTracks(pieces, tracks, times) };
}
