// SOLIDS live: the pieces re-cut from the damage off the main thread (daedala/solvers/mpm-fragments)
import { fragments } from 'daedala/solvers/mpm-fragments';
import { TARGETS } from './targets.js';

onmessage = e => {
  const { id, rest, lattice, damage, current, gone, fibre, grain, apart, loose } = e.data, spec = TARGETS[id]();
  const F = fragments({ rest, lattice, damage, current, gone, fibre: fibre ?? undefined, grain: grain ?? undefined, sdf: spec.sdf, minCells: 6, dustPieces: true, apart, loose: loose ?? undefined });
  const m = F.mesh;
  postMessage({ loose: F.loose, solid: F.solidCount, pieces: F.pieces.map(p => p.particles), mesh: { position: m.position, normal: m.normal, crack: m.crack, piece: m.piece, index: m.index, skin: m.skin, weight: m.weight } },
    [m.position.buffer, m.normal.buffer, m.crack.buffer, m.piece.buffer, m.index.buffer, m.skin.buffer, m.weight.buffer]);
};
