// The sheet metal station: a 1 mm 5754-H111 aluminium sheet (daedala/solvers/shell's measured material, at the station's
// 1 mm) clamped at its corners in the station's frame, or (material 'steel') a 0.8 mm DC04 steel panel held all round its
// edge, struck by the ball: Daedala's thin-shell solver (membranes and hinges that yield and harden, tearing past the
// strain limit). The same for the bake and the page's live mode.
//   createSheetSim(station, { ballIn, ball, edge (m, the triangles' side), tear, material: 'aluminium' | 'steel', held:
//   'clamps' | 'edges' }) -> { shell, step(dt), pinned, material }
import { createShell, shellSheet, SHELL_MATERIALS } from 'daedala/solvers/shell';

export const SHEET_SOLVER = 'Thin shell: membranes and hinges that yield and harden (von Mises), tearing past the strain limit (daedala/solvers/shell)';
export const SHEET_MATERIAL = { ...SHELL_MATERIALS.al5754, thickness: 1e-3 };
// the steel panel (a car door's skin): DC04 deep-drawing steel, 0.8 mm, held all round its edge by the frame
export const STEEL_MATERIAL = { ...SHELL_MATERIALS.steelDC04 };
export const sheetMaterial = kind => kind === 'steel' ? STEEL_MATERIAL : SHEET_MATERIAL;
// the sheet stands in the station's y-z plane facing -x: built in x-y facing +z, then turned 90 degrees about y,
// (x, y, z) -> (z, y, -x), and moved onto the station's centre
const turn = p => [p[2], p[1], -p[0]];

export function createSheetSim(st, { ballIn, ball = { diameter: 0.05, mass: 0.5138 }, edge = 0.006, tear = true, damping = 0, material = 'aluminium', held = material === 'steel' ? 'edges' : 'clamps' } = {}) {
  const MAT = sheetMaterial(material);
  const [, H, Wd] = st.target.size, sh = shellSheet({ size: [Wd, H], center: [0, 0, 0], edge, axis: 'z' }), n = sh.P.length / 3, C = st.centre;
  const P = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) { const q = turn([sh.P[i * 3], sh.P[i * 3 + 1], sh.P[i * 3 + 2]]); P[i * 3] = q[0] + C[0]; P[i * 3 + 1] = q[1] + C[1]; P[i * 3 + 2] = q[2] + C[2]; }
  // held where the stand's clamps grip it (their boxes, in the sheet's plane)
  const pinned = new Uint8Array(n);
  if (held === 'edges') { for (let i = 0; i < n; i++) if (Math.abs(P[i * 3 + 1] - C[1]) > H / 2 - 0.012 || Math.abs(P[i * 3 + 2] - C[2]) > Wd / 2 - 0.012) pinned[i] = 1; }
  else for (let i = 0; i < n; i++) for (const c of st.stand.clamps ?? []) if (Math.abs(P[i * 3 + 1] - c.centre[1]) <= c.size[1] / 2 + 1e-6 && Math.abs(P[i * 3 + 2] - c.centre[2]) <= c.size[2] / 2 + 1e-6) pinned[i] = 1;
  const r = ball.diameter / 2;
  const shell = createShell({ P, tris: sh.tris, material: MAT, thickness: MAT.thickness, pinned, tear, damping,
    spheres: [{ center: ballIn.p.slice(), radius: r, mass: ball.mass, velocity: ballIn.v.slice() }] });
  return { shell, pinned, points: n, material: MAT, step: dt => shell.step(dt) };
}
