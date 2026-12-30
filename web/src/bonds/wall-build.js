// The brick wall station's wall, the same for the bake (tools/bonds/bake-wall.mjs) and the page's live mode: clay bricks
// (210 x 100 x 50 mm, 10 mm joints, stretcher bond) on the floor, as Daedala's bond network holds them
// (daedala/solvers/bonds: brickWall, MASONRY and BRICK are the measured replicated Groningen clay brick masonry). The bricks
// within `fineRadius` of where the ball will hit are cut into Voronoi pieces (they crack as bricks do if hit directly);
// the rest in halves (the potential crack across a brick's middle). Browser-safe.
//   buildWall(station, { impact: [x, y, z] (world), fineRadius, finePieces, seed }) ->
//     { pieces (world: { local, c, density, faces, brick, course, box }), bonds (world), length, height, thickness, toWorld }
import { brickWall, MASONRY } from 'daedala/solvers/bonds';

// The wall is laid along local +x with its face toward local +z; the station's wall runs along world z with its face to
// -x (the ball comes along +x): a turn of 90 degrees about y, (x, y, z) -> (z, y, -x), then moved onto the station.
const turn = p => [p[2], p[1], -p[0]];

export function buildWall(st, { impact = st.impact, fineRadius = 0.2, finePieces = 6, seed = 7, courses = null } = {}) {
  const [l, t, h] = MASONRY.brick, j = MASONRY.joint, L = l + j, H = h + j;
  const bricks = Math.max(2, Math.round(st.target.size[2] / L)), nc = courses ?? Math.max(2, Math.round(st.target.size[1] / H));
  const length = bricks * L, height = nc * H, base = st.target.base ?? 0;
  // world = turn(local) + offset; the wall's middle on the station's centre line, its foot on the floor (base)
  const offset = [st.centre[0] - t / 2, base, st.centre[2] + length / 2];
  const toWorld = p => { const q = turn(p); return [q[0] + offset[0], q[1] + offset[1], q[2] + offset[2]]; };
  const toLocal = p => { const q = [p[0] - offset[0], p[1] - offset[1], p[2] - offset[2]]; return [-q[2], q[1], q[0]]; };
  const hit = toLocal(impact);
  const wall = brickWall({
    bricks, courses: nc, origin: [0, 0, 0], seed,
    split: c => Math.hypot(c[0] - hit[0], c[1] - hit[1]) < fineRadius ? finePieces : 2,
  });
  const pieces = wall.pieces.map(p => {
    const local = new Float32Array(p.local.length);
    for (let i = 0; i < p.local.length; i += 3) { const q = turn([p.local[i], p.local[i + 1], p.local[i + 2]]); local[i] = q[0]; local[i + 1] = q[1]; local[i + 2] = q[2]; }
    const a = toWorld(p.brickBox[0]), b = toWorld(p.brickBox[1]), box = [[0, 1, 2].map(k => Math.min(a[k], b[k])), [0, 1, 2].map(k => Math.max(a[k], b[k]))];
    return { local, c: toWorld(p.c), density: p.density, brick: p.brick, course: p.course, faces: p.faces.map(f => ({ pts: f.pts.map(turn), n: turn(f.n), inside: f.inside })), box };
  });
  const bonds = wall.bonds.map(b => ({ ...b, at: toWorld(b.at), n: turn(b.n), t1: turn(b.t1) }));
  return { pieces, bonds, length, height, thickness: t, bricks: wall.bricks, toWorld, toLocal, brickSize: [l, t, h], joint: j };
}

// Triangles for drawing one piece (about its centre), and per vertex:
//   fresh  1 on a face a brick broke along (the clay's inside)
//   joint  1 on a face in a joint between bricks (mortar once exposed); 0 on the wall's own faces
//   bb     its distances (m) to the brick's box below, above, before and after along the wall: on the wall's faces,
//          within half a joint of one of them across the face is mortar (a face looking up shows no bed joint, one
//          looking along the wall no head joint: those distances are 1)
//   buv    where it is on its brick's face (m from the brick's own corner, the box less its half joints): along the wall
//          and up on the front and back, along and across on the top and bottom, across and up on the ends
//   rest   where it stood in the wall (m, the station's frame): for textures on broken faces and mortar
//   tan    the direction buv's u runs along on the face (at rest): with the face's normal, a normal map's frame
//   fsz    the size (m) of a whole brick's face along u and v there (front: its length and height, top: length and
//          thickness, end: thickness and height): buv / fsz is where on a photographed brick
// lengthAxis: the world axis the wall runs along (2: z, the Gauntlet's wall; 0: x); `bounds` is the wall's [min, max].
export function pieceTriangles(piece, bounds, lengthAxis = 2) {
  const P = [], N = [], F = [], B = [], J = [], U = [], RS = [], TG = [], FS = [], [mn, mx] = piece.box, c = piece.c, e = 1e-6;
  const [bl, bt, bh] = MASONRY.brick, hj = MASONRY.joint / 2;
  const L = lengthAxis, T = L === 2 ? 0 : 2;   // (the thickness axis; height is y)
  for (const f of piece.faces) {
    // a face on a plane of the brick's box that is not the wall's outer surface is a joint face
    const w = f.pts.map(p => [p[0] + c[0], p[1] + c[1], p[2] + c[2]]);
    const onBox = k => w.every(p => Math.abs(p[k] - mn[k]) < e) || w.every(p => Math.abs(p[k] - mx[k]) < e);
    const outer = k => bounds && (w.every(p => Math.abs(p[k] - bounds[0][k]) < e) || w.every(p => Math.abs(p[k] - bounds[1][k]) < e));
    const joint = !f.inside && ((onBox(1) && !outer(1)) || (onBox(L) && !outer(L))) ? 1 : 0;
    const up = Math.abs(f.n[1]) > 0.5, along = Math.abs(f.n[L]) > 0.5;
    // (u runs along the wall on the front, back, top and bottom, across it on the ends; a broken face: along the wall,
    // kept in its plane)
    const ax = [0, 0, 0]; ax[along ? T : L] = 1;
    const dn = ax[0] * f.n[0] + ax[1] * f.n[1] + ax[2] * f.n[2]; let tg = [ax[0] - dn * f.n[0], ax[1] - dn * f.n[1], ax[2] - dn * f.n[2]], tl = Math.hypot(...tg);
    if (tl < 0.2) { tg = [0, 1, 0]; const d2 = f.n[1]; tg = [-d2 * f.n[0], 1 - d2 * f.n[1], -d2 * f.n[2]]; tl = Math.hypot(...tg) || 1; }
    tg = tg.map(x => x / tl);
    for (let i = 1; i + 1 < f.pts.length; i++) for (const k of [0, i, i + 1]) {
      const p = f.pts[k], q = w[k], y = q[1], z = q[L];
      P.push(p[0], p[1], p[2]); N.push(f.n[0], f.n[1], f.n[2]); F.push(f.inside ? 1 : 0); J.push(joint);
      B.push(up ? 1 : y - mn[1], up ? 1 : mx[1] - y, along ? 1 : z - mn[L], along ? 1 : mx[L] - z);
      if (up) U.push(q[L] - mn[L] - hj, q[T] - mn[T]); else if (along) U.push(q[T] - mn[T], q[1] - mn[1] - hj); else U.push(q[L] - mn[L] - hj, q[1] - mn[1] - hj);
      RS.push(q[0], q[1], q[2]); TG.push(tg[0], tg[1], tg[2]);
      if (up) FS.push(bl, bt); else if (along) FS.push(bt, bh); else FS.push(bl, bh);
    }
  }
  return { position: new Float32Array(P), normal: new Float32Array(N), fresh: new Float32Array(F), joint: new Float32Array(J), bb: new Float32Array(B), buv: new Float32Array(U), rest: new Float32Array(RS), tan: new Float32Array(TG), fsz: new Float32Array(FS) };
}
// the wall's bounds from its pieces' brick boxes
export const wallBounds = pieces => { const a = [Infinity, Infinity, Infinity], b = [-Infinity, -Infinity, -Infinity]; for (const p of pieces) for (let k = 0; k < 3; k++) { a[k] = Math.min(a[k], p.box[0][k]); b[k] = Math.max(b[k], p.box[1][k]); } return [a, b]; };
