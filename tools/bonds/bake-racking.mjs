// BONDS: bake a clay brick wall racked by a ram until it fails along one stepped diagonal crack: the half-size of Korswagen,
// Longo and Rots's walls (2020, Engineering Structures 211:110365; their 3.07 x 2.69 m walls are Daedala's measured check,
// test/unit/bonds.test.js), 7 bricks by 22 courses (1.54 x 1.32 m) glued between two steel beams, the top beam held level
// and loaded with their 0.46 MPa overburden, then pushed sideways 30 mm at 0.1 m/s (the tests stopped at 0.7 per mille:
// light damage; this goes on to the wall's shear failure, its two halves sliding apart along the crack). Daedala's bond
// network on Rapier, the bonds' measured stiffness, 10 us substeps, 1,000 frames a second. The same files as the wall
// station's (web/src/bonds/wall.js plays them), plus geo_kind (1: a steel beam) and per frame the ram's force.
// Placed at lab.json's 'racking' station if there is one, else beside the line; the wall along x, its face to +z.
//   node --import ./tools/register.mjs tools/bonds/bake-racking.mjs [--push m] [--speed m/s] [--contactHz Hz] [--gap m] [--scatter cov] [--seed n] [--out name]
import { mkdirSync, writeFileSync } from 'node:fs';
import { ROOT } from '../daedala-dir.mjs';
import { lab } from '../../web/src/shared/lab.js';
import { pieceTriangles, wallBounds } from '../../web/src/bonds/wall-build.js';
import { createRigidWorld } from 'daedala/solvers/rigid';
import { brickWall, MASONRY } from 'daedala/solvers/bonds';

const a = process.argv.slice(2), A = {};
for (let i = 0; i < a.length; i++) if (a[i].startsWith('--')) A[a[i].slice(2)] = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true;
const st = lab.stations.find(s => s.id === 'racking') ?? { id: 'racking', role: 'BONDS', centre: [12.9, 0, 1.6] };
const out = ROOT + `web/public/data/bonds/${A.out ?? 'racking'}/`, push = +(A.push ?? 0.03), speed = +(A.speed ?? 0.1);
mkdirSync(out, { recursive: true });
const R = await (async () => { const m = await import('@dimforge/rapier3d-simd-compat'); const r = m.default ?? m; await r.init(); return r; })();
const bricks = 7, courses = 22, beamH = 0.15;
const probe = brickWall({ bricks, courses, split: 2 }), Wd = probe.length, Ht = probe.height;
// (run about the station's own origin O: Rapier's positions are float32, a micrometre a step 10 m out, as large as a bond's
// stretch at its strength; the frames are moved back by O)
const O = [st.centre[0], 0, st.centre[2]], C0 = [0, st.centre[1], 0];
const origin = [C0[0] - Wd / 2, C0[1] + beamH, C0[2] - 0.05];
const topPiece = probe.pieces.length, botPiece = topPiece + 1;
// (the joints' strengths scattered joint to joint by the masonry's measured coefficient of variation, MASONRY.bondCoV;
// --scatter 0 for identical joints)
const scatter = A.scatter !== undefined ? +A.scatter : MASONRY.bondCoV, seed = +(A.seed ?? 1);
const wall = brickWall({ bricks, courses, split: 2, origin, footingGlued: true, cap: 'glued', capPiece: topPiece, scatter, seed });
// the steel beams as pieces of their own: the top one moves, the bottom one is the ground's (its bonds are the footing's)
const beamBox = (cy) => {
  const h = [Wd / 2 + 0.05, beamH / 2, 0.08], c = [C0[0], cy, C0[2]], pts = [];
  for (let k = 0; k < 8; k++) pts.push([k & 1 ? h[0] : -h[0], k & 2 ? h[1] : -h[1], k & 4 ? h[2] : -h[2]]);
  const quad = (i, n) => ({ pts: i.map(j => pts[j]), n, inside: 0 });
  const faces = [quad([0, 4, 6, 2], [-1, 0, 0]), quad([1, 3, 7, 5], [1, 0, 0]), quad([0, 1, 5, 4], [0, -1, 0]), quad([2, 6, 7, 3], [0, 1, 0]), quad([0, 2, 3, 1], [0, 0, -1]), quad([4, 5, 7, 6], [0, 0, 1])];
  return { local: Float32Array.from(pts.flat()), c, density: 7850 * 0.25, faces, box: [[c[0] - h[0], c[1] - h[1], c[2] - h[2]], [c[0] + h[0], c[1] + h[1], c[2] + h[2]]], steel: true };
};
const top = beamBox(origin[1] + Ht + beamH / 2), bottom = beamBox(origin[1] - beamH / 2);
// (the contacts: the joints' residual friction (a piece's contacts count once its bonds have gone), shapes shrunk 0.1 mm,
// so a joint whose bond has gone closes 0.2 mm before its faces bear, not 2 mm, and stiff, below)
const contactHz = +(A.contactHz ?? 10000), gap = +(A.gap ?? 1e-4);
const dt = 1e-5, w = createRigidWorld(R, { dt, maxSpeed: 150, size: 0.1, gap, friction: MASONRY.residualFriction ?? MASONRY.friction, restitution: 0, contactHz });
w.addStatic(new Float32Array([-4, C0[1], -4, 4, C0[1], -4, 4, C0[1], 4, -4, C0[1], 4]), new Uint32Array([0, 2, 1, 0, 3, 2]));
w.addPieces([...wall.pieces, top]);
const [botK] = w.addKinematic([bottom]);   // (it stands still: its pose is the ground's)
// (the contacts stiffer than Rapier's default, 30 Hz: under the overburden's 0.46 MPa the bricks of the broken bed joints
// sank into each other about 4 mm a joint at 30 Hz, the top coming down 97 mm by the end; --contactHz 0 keeps the default)
const net = w.addBonds(wall.bonds), B = w.body(topPiece);
B.setEnabledRotations(false, false, false, true); B.setEnabledTranslations(true, true, false, true);
const N = 0.46e6 * Wd * 0.1, caps = net.list.map((b, i) => b.kind === 'cap' ? i : -1).filter(i => i >= 0);
for (const p of wall.pieces) p.box = p.brickBox;
const all = [...wall.pieces, top, bottom], np = all.length, bounds = wallBounds(wall.pieces);
// geometry, in the wall station's format (bb: distances to each brick's box for the mortar; the beams have none)
const tri = all.map(p => p.steel ? { ...pieceTriangles({ ...p, box: [[-1e3, -1e3, -1e3], [1e3, 1e3, 1e3]] }, null, 0), steel: 1 } : { ...pieceTriangles(p, bounds, 0), steel: 0 });
const V = tri.reduce((t, g) => t + g.position.length / 3, 0);
const gp = new Float32Array(V * 3), gn = new Float32Array(V * 3), gb = new Float32Array(V * 4), gu = new Float32Array(V * 2), gr = new Float32Array(V * 3), gt = new Float32Array(V * 3), gz = new Float32Array(V * 2), gf = new Uint8Array(V), gj = new Uint8Array(V), gk = new Uint8Array(V), gi = new Uint16Array(V);
let o = 0; tri.forEach((g, k) => { const n = g.position.length / 3; gp.set(g.position, o * 3); gn.set(g.normal, o * 3); gb.set(g.bb, o * 4); gu.set(g.buv, o * 2); gr.set(g.rest, o * 3); gt.set(g.tan, o * 3); gz.set(g.fsz, o * 2); for (let i = 0; i < n; i++) { gf[o + i] = g.fresh[i] ? 255 : 0; gj[o + i] = g.joint[i] ? 255 : 0; gk[o + i] = g.steel ? 255 : 0; gi[o + i] = k; } o += n; });
const T0 = performance.now();
// the overburden: ramped over 20 ms, held 10 ms
for (let s = 0; s < 0.03 / dt; s++) { B.applyImpulse({ x: 0, y: -N * Math.min(1, s * dt / 0.02) * dt, z: 0 }, true); B.setLinvel({ x: 0, y: B.linvel().y, z: 0 }, true); w.step(); }
const x0 = B.translation().x, fps = 1000, seconds = push / speed + 0.05, frames = Math.round(seconds * fps) + 1, per = Math.round(1 / fps / dt);
const xf = new Float32Array(frames * np * 7), force = new Float32Array(frames), drift = new Float32Array(frames), events = [];
const capture = f => {
  for (let k = 0; k < np; k++) { const { t, q } = w.transform(k), j = (f * np + k) * 7; xf[j] = t.x + O[0]; xf[j + 1] = t.y + O[1]; xf[j + 2] = t.z + O[2]; xf[j + 3] = q.x; xf[j + 4] = q.y; xf[j + 5] = q.z; xf[j + 6] = q.w; }
  force[f] = caps.reduce((t, i) => t + net.state(i).force[0], 0); drift[f] = B.translation().x - x0;
};
capture(0);
let tt = 0, first = { joint: null, brick: null };
for (let f = 1; f < frames; f++) {
  for (let s = 0; s < per; s++) {
    const v = tt < push / speed ? speed * Math.min(1, tt / 0.01) : 0;
    B.applyImpulse({ x: 0, y: -N * dt, z: 0 }, true); B.setLinvel({ x: v, y: B.linvel().y, z: 0 }, true);
    w.step(); tt += dt;
    for (const e of net.events) {
      const kind = e.kind === 'brick' ? 'break' : 'crack', d = (B.translation().x - x0) / Ht;
      if (kind === 'crack' && first.joint === null) first.joint = d; if (kind === 'break' && first.brick === null) first.brick = d;
      const prev = events[events.length - 1];
      if (prev && Math.abs(prev.t - tt) < 0.002 && prev.kind === kind && Math.hypot(prev.p[0] - e.at[0], prev.p[1] - e.at[1]) < 0.15) { prev.count++; continue; }
      events.push({ t: +tt.toFixed(5), kind, p: e.at.map((x, c) => +(x + O[c]).toFixed(3)), speed: 0, energy: 0, mass: 0, size: 0.1, count: 1, material: kind === 'break' ? 'brick' : 'mortar', mode: e.mode });
    }
  }
  capture(f);
}
const simS = (performance.now() - T0) / 1000;
const wr = (n, arr) => { writeFileSync(out + n, Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength)); return arr.byteLength; };
let bytes = 0;
for (const [n, arr] of [['geo_pos', gp], ['geo_nrm', gn], ['geo_bb', gb], ['geo_fresh', gf], ['geo_joint', gj], ['geo_buv', gu], ['geo_rest', gr], ['geo_tan', gt], ['geo_fsz', gz], ['geo_kind', gk], ['geo_piece', gi], ['xf', xf], ['ball', new Float32Array(frames * 6)], ['force', force], ['drift', drift]]) bytes += wr(n, arr);
const peak = Math.max(...force), dPeak = drift[force.indexOf(peak)];
const crack = net.list.map((b, i) => ((b.kind === 'bed' || b.kind === 'head') && (!b.alive || b.fmax > 5)) ? b.kind : null).filter(Boolean);
// the crack at the end of the push: per course of the wall's body (two courses off the beams), its widest head joint
// (the x move of the piece to its right less that of the piece to its left), and the line through those
const lastF = frames - 1, moveX = k => xf[(lastF * np + k) * 7] - xf[k * 7], widest = [];
for (let cj = 2; cj < courses - 2; cj++) {
  const row = wall.pieces.map((p, k) => [p.c[0], moveX(k), p.course]).filter(r => r[2] === cj).sort((p, q) => p[0] - q[0]);
  let best = [0, 0]; for (let i = 0; i + 1 < row.length; i++) { const o2 = row[i + 1][1] - row[i][1]; if (o2 > best[1]) best = [(row[i][0] + row[i + 1][0]) / 2, o2]; }
  widest.push([best[0], (cj + 0.5) * Ht / courses, best[1]]);
}
const fit = (() => { const P = widest.filter(q => q[2] > 0.01); if (P.length < 3) return { angle: null, spread: null }; const mx = P.reduce((t, q) => t + q[0], 0) / P.length, my = P.reduce((t, q) => t + q[1], 0) / P.length; let sxx = 0, syy = 0, sxy = 0; for (const q of P) { sxx += (q[0] - mx) ** 2; syy += (q[1] - my) ** 2; sxy += (q[0] - mx) * (q[1] - my); } const hf = (sxx + syy) / 2, rr = Math.sqrt((sxx - syy) ** 2 / 4 + sxy * sxy); return { angle: +Math.abs(0.5 * Math.atan2(2 * sxy, sxx - syy) * 180 / Math.PI).toFixed(1), spread: +Math.sqrt(Math.max(0, hf - rr) / (hf + rr)).toFixed(2) }; })();
const F69 = force[drift.findIndex(d => d >= 0.69e-3 * Ht)];
const meta = {
  station: st.id, geoVersion: 2, lengthAxis: 0, solver: 'Bonded bricks: a network of mortar and brick bonds (tension, shear, compression, fracture energy) on Rapier rigid bodies', material: 'clay brick in mortar',
  fps, frames, duration: +((frames - 1) / fps).toFixed(4), noBall: true, hasKind: true, events, pieces: np, pieceBrick: all.map((p, k) => p.brick ?? -1 - k),
  wall: { length: Wd, height: Ht, bricks, courses, overburdenMPa: 0.46, push, speed }, ram: { force: 'force', drift: 'drift', peak: +peak.toFixed(0), peakDrift: +dPeak.toFixed(5) },
  checks: {
    mortarBeforeBrick: { firstJointDrift: first.joint, firstBrickDrift: first.brick, holds: first.joint !== null && (first.brick === null || first.brick > first.joint), source: 'Korswagen et al. 2020: cracks through the joints; bricks cut only in the last step' },
    steppedCrack: { bed: crack.filter(k => k === 'bed').length, head: crack.filter(k => k === 'head').length, source: 'Korswagen et al. 2020, Fig. 6 and 8: a stair-case crack through bed and head joints at 55-56 degrees' },
    peakLoad: { kN: +(peak / 1e3).toFixed(1), at069: +(F69 / 1e3).toFixed(1), note: 'half the length and height of their walls (and half the overburden force): their 3.07 m walls carried 105-113 kN at 0.69 per mille, so 52.5-56.5 kN here; Daedala test: 106 kN for the full size' },
    oneCrack: { openingMm: widest.map(q => +(q[2] * 1e3).toFixed(1)), coursesOver15mm: widest.filter(q => q[2] > 0.015).length, courses: widest.length, angle: fit.angle, spread: fit.spread, bedBondsGone: net.list.filter(b => b.kind === 'bed' && !b.alive).length, bedBonds: net.list.filter(b => b.kind === 'bed').length, scatter, source: 'Korswagen et al. 2020, Fig. 6 and 8: one stair-case crack; joints softening with their friction kept (Lourenco and Rots 1997), scattered and with the residual friction of Licciardello and Esposito 2019, Table 16' },
  },
  bytes, substep: dt, timing: { simSeconds: +simS.toFixed(1) },
};
writeFileSync(out + 'meta.json', JSON.stringify(meta));
console.log(`wrote ${out} (${(bytes / 1e6).toFixed(1)} MB) in ${simS.toFixed(1)} s; ${np} pieces; peak ${(peak / 1e3).toFixed(1)} kN at ${(dPeak * 1e3).toFixed(1)} mm, ${(F69 / 1e3).toFixed(1)} kN at 0.69 per mille; broken ${JSON.stringify(net.counts)}; ${JSON.stringify(meta.checks.mortarBeforeBrick)}; crack ${JSON.stringify({ ...meta.checks.oneCrack, source: undefined })}`);
w.free();
