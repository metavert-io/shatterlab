// Dust from Daedala's smoke solver where things break: a smoke grid round the station (daedala/solvers/smoke, on the
// page's GPU), a burst put in at every crack the station's solver reports (inject), the grid's dust drawn as a lit volume,
// and the grit that falls out of it. The air carries the dust: the bursts push it out along the ball's way, the projection
// keeps the flow incompressible (so a puff rolls up, spreads and slows), and dusty air, heavier than clean air, sinks.
//
//   - How much goes into the air: a share of the mass each crack damages, FINES (chosen: 0.025 %, at most 0.05 g a crack:
//     the fines a blow chips off its cracks to hang in the air, a few hundredths of a gram from a plate: far under the few
//     per cent under 75 micrometres a crushed brittle solid yields in all, most of which falls at once; wood a tenth of
//     that, and ice a quarter of both share and cap, finesOf and burstMaxOf); thrown out at a share of the blow's
//     speed (chosen: a fifth, at most 8 m/s), along the ball's line and away from the impact. A brick wall whose
//     joints are given (the wreck) gives its dust from its joints as they part and its bricks as they snap, by their
//     crushed faces (JOINTS below): brick red-brown and mortar pale grey, mixed in the air by the mortar's share
//     (carried as the grid's second scalar).
//   - Sinking: the smoke solver's weight is the downward acceleration per unit of density: dust at c kg/m^3 makes the air
//     heavier by c, so it sinks at g c / rho_air: weight = 9.81 / 1.204 = 8.15 m/s^2 per kg/m^3. (Fines of 5-10 micrometres
//     settle out of still air at millimetres a second, Stokes's law: nothing in the seconds shown.)
//   - How it looks: extinction by its mass, kappa = 3 Q / (2 rho_p d) with Q = 2 (particles much larger than the
//     wavelength: Bohren and Huffman, Absorption and Scattering of Light by Small Particles, 4.4), d 5 micrometres
//     and rho_p the particles' own density: 2,500 kg/m^3 for mineral dust (240 m^2/kg), 1,500 for wood (its cell
//     wall, Kellogg and Wangaard 1969, Wood and Fiber 1: 400 m^2/kg), 917 for ice (650 m^2/kg). Lit by the room's own
//     lights, found in the scene (the key, the soft box, the rims, the front card), each by the light it puts on the
//     station (its intensity over the square of its distance, its cone): scattered forward as mineral dust does,
//     Henyey-Greenstein with g = 0.7 (the asymmetry of desert dust in the visible, Dubovik et al. 2002, J. Atmos.
//     Sci. 59), blended with an even share for the light scattered many times inside a thick puff (chosen: 0.6 even,
//     0.4 forward), so a lit puff is as bright as a matte surface of its colour and glows when lit from behind; the
//     even share comes through a shallower shadow (MS_B). Shadowed in itself: the two strongest lights' transmittance
//     through the grid, marched from every cell toward each light after every step (a precomputed shadow term, a
//     compute pass; the station's target and its table opaque in it), read with the density; the next two lights take
//     the shadow of whichever of those lies nearer their way. Its edges are worn by noise below the grid's cells (a
//     slow warp and two octaves, chosen), stronger where the dust is thin, so a puff has wisps rather than a soft
//     outline.
//   - Colour by material (chosen from photographs of each crushed): porcelain white, brick red-brown, concrete grey,
//     wood pale, ice white. None from the wet clay brick (dustOf).
//   - Grit: the coarse part of what is crushed, 0.3-1.5 mm (chosen; none from wood, whose coarse debris are its
//     splinters), thrown from each burst, falls on an arc, bounces
//     once (restitution 0.4, its speed along the floor kept by 0.6: chosen, a stone chip on concrete), lands on the floor
//     or the station's table and stays there, lit as matte grains (Lambertian spheres). Closed-form: it scrubs both ways.
//   - Time: the grid follows the station's time. Played forward it steps along (1/240 s a step); taken back, it is reset
//     and run again to the time shown, its bursts held until their moments, a few steps a frame; behind the time shown
//     by more than a frame's steps (a scrub, a cut), its steps lengthen to as much as 1/30 s, so it catches up within a few
//     frames. Live, the bursts come as the live run reports them.
//
//   const d = createSmokeDust(THREE, renderer, scene, { station, material, events, ballDir })
//   d.setTime(t)   the station's time (s from the ball at its entry plane); d.live(on); d.burst(event)
import { createSmoke } from 'daedala/solvers/smoke';
import { Fn, Loop, uniform, vec2, vec3, vec4, float, int, fract, clamp, min, max, exp, smoothstep, positionWorld, cameraPosition, normalize, mix, If, Break, hash, screenCoordinate, dot, pow, instancedArray, instanceIndex, attribute, uv, step, saturate, abs, acos, getViewPosition, viewportDepthTexture, screenUV, cameraProjectionMatrixInverse, texture3D, textureStore, uvec3, sqrt } from 'three/tsl';

export const DUSTY = {
  ceramic: [0.93, 0.92, 0.89], concrete: [0.62, 0.62, 0.6], 'brick wall': [0.58, 0.36, 0.26],
  wood: [0.86, 0.76, 0.6], ice: [0.95, 0.97, 1.0],
};
// (none from the wet clay brick, an unfired green brick: the water in it holds its fines together, so the ball dents,
// smears and tears it and puts no dust in the air)
const DUSTLESS = /^clay brick$|wet clay/i;
// a material's dust colour, or null where it makes none (the set pieces name theirs in full: 'clay brick in mortar')
export function dustOf(material = '') {
  if (DUSTLESS.test(material)) return null;
  return DUSTY[material] ?? (/brick|clay/i.test(material) ? DUSTY['brick wall'] : /concrete|mortar|cement|masonry/i.test(material) ? DUSTY.concrete
    : /ceramic|porcelain|tile/i.test(material) ? DUSTY.ceramic : /wood|oak|pine|timber/i.test(material) ? DUSTY.wood : /^ice/i.test(material) ? DUSTY.ice : null);
}
// the mass a crack damages: as reported, or, where it reports none (a slow press's cracks), its face (its size squared)
// crushed 2 mm deep at 2,000 kg/m^3 (chosen)
const damaged = e => e.mass > 0 ? e.mass : (e.size ?? 0.02) ** 2 * 0.002 * 2000;
export const FINES = 0.00025;
// (wood gives a tenth of that, chosen: wood crushed along or across its grain fails by its cell walls buckling and
// folding, and is pressed together rather than ground to powder (Gibson and Ashby, Cellular Solids, 2nd ed. 1997,
// ch. 10): the oak end-on keeps most of what the ball crushes as a packed crater lining and its splinters, and puts a
// small, quick puff of fibre in the air, not a brittle solid's cloud)
// (ice a quarter of it, 0.00625 %, chosen: no source gives ice's fine fraction either way, so it is set to give an
// optical depth of about one through the middle of its puff at its densest (tour r 38), which keeps the clear ice and
// the ball the subject of the shot; its cap a crack, BURST_MAX, follows the same factor, burstMaxOf)
const ICE_FINES = 0.25;
const finesOf = material => FINES * (/wood|oak|pine|timber/i.test(material) ? 0.1 : /^ice/i.test(material) ? ICE_FINES : 1);
// a wall's joints: the dust a brick wall gives as it comes apart, from its joints as they part (the wall's joints as
// BONDS draws them opening, web/src/bonds/joints.js, followed by tools/solids/wreck-joints.mjs to where their faces are
// 5 mm apart: each joint's time, place, face area and its bricks' speed then). A parted joint crushes a layer DEPTH thick
// at the face where it parted (chosen: 0.1 mm, half in the brick's fired skin and half in the mortar's weak paste at the
// brick's face, a few of its sand's finest grains; the parted joints' faces are 7.8 m^2 in all), brick at RHO_B (1,900
// kg/m^3, a clay brick's) and lime-cement mortar at RHO_M (1,800, hardened); of what it crushes, the share finer than
// D_FINE stays in the air: a crushed brittle solid's fragments follow a power law in size, the mass finer than d a share
// (d / d_max)^(3 - D) of the whole (Turcotte 1986, J. Geophys. Res. 91(B2), Fractals and fragmentation; D = 2.5, his
// typical value for crushing), with d_max the mortar's sand's top size, 2 mm (EN 13139's 0/2 mm masonry sand), and D_FINE
// 20 micrometres (fines that settle at a centimetre a second or less, Stokes's law: they hang through the shot): 10 %.
// A brick that snaps (a break) gives the same from its two broken faces, its size squared. About 0.17 kg in the air from
// the whole wall, about half brick and half mortar
export const JOINTS = { DEPTH: 1e-4, RHO_B: 1900, RHO_M: 1800, D_FINE: 20e-6, D_MAX: 2e-3, D: 2.5 };
const CRUSH_FINES = (JOINTS.D_FINE / JOINTS.D_MAX) ** (3 - JOINTS.D);
// (a number in [0, 1) from an integer: one step of mulberry32)
const hashUnit = n => { let t = (n + 0x6d2b79f5) | 0; t = Math.imul(t ^ (t >>> 15), 1 | t); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
// (the mortar's dust colour, linear: lime-cement mortar crushed, a pale warm grey, lighter than the brick's red-brown;
// chosen from photographs of crushed lime mortar; the mix of the two by the mortar's share of the dust where it goes)
export const MORTAR_DUST = [0.66, 0.64, 0.6];
// (the air a falling brick drags along: its added mass, half the air it displaces (a sphere's, chosen for a brick),
// shared among its joints, put into the air at each joint as it parts; a brick of the wall 0.215 x 0.1 x 0.05 m)
const BRICK_V = 0.215 * 0.1 * 0.05, ADDED = 0.5;
const BURST_MAX = 5e-5;   // kg: no one crack's burst more than 0.05 g (a brick wall's cracks report whole bricks' mass)
// (ice's a quarter of it, 0.0125 g a crack, chosen with ice's FINES and for the same reason: it follows ice's factor,
// ICE_FINES, so the crack that reports most of the slab's mass gives a quarter as the rest do)
const burstMaxOf = material => BURST_MAX * (/^ice/i.test(material) ? ICE_FINES : 1);
// kg: a station's crack bursts together at most 5 g (chosen: a brick wall's thousand-odd cracks would otherwise put 58 g
// in the air by their share of the bricks' mass; each burst is scaled down alike). A wall given its joints is not under it:
// its dust is from its crushed faces
const TOTAL_MAX = 5e-3;
// ice's fines do not hang: in the room's air (20 C, half saturated: chosen) a grain of ice melts within milliseconds
// (the largest airborne fines, D_FINE, 20 micrometres, in about 20 ms: 334 kJ/kg to melt it, conducted from the air and
// given by the vapour that condenses on it at 0 C, both to a sphere in still air) and then evaporates as a droplet
// does, its diameter squared shrinking at K = 8 D (rho_s(T_d) - rho_a) / rho_w (Hinds, Aerosol Technology, 2nd ed.
// 1999, ch. 13: the d-squared law, the vapour at its surface that of the droplet's own temperature). The droplet cools
// as it evaporates, to T_d where the heat the air conducts to it pays for the vapour leaving it, k (T - T_d) = L D
// (rho_s(T_d) - rho_a): 13.2 C, so the vapour it gives is 2.9 g/m^3 over the air's, not the 8.6 g/m^3 by which the air
// at 20 C falls short of saturation (D = 2.5e-5 m^2/s, water vapour in air; k = 0.0257 W/(m K), air; L = 2.45 MJ/kg;
// rho_s by the Magnus formula, Alduchov and Eskridge 1996, J. Appl. Meteor. 35; rho_w 1,000, the grain melted). The
// melting adds about 3 % to a grain's life, left out. The largest are gone in tau = D_FINE^2 / K, 0.70 s.
// Their sizes as crushing gives them (the number of grains of size d0 going as d0^-3.5, the mass finer than d as
// d^0.5, D = 2.5), from D_MIN to D_FINE, each shrinking by the d-squared law, d^2 = d0^2 - K t: the mass left (left),
// taken from the grid's dust as its dissipation step by step, and the light they stop, their cross-sections' sum, Q pi
// d^2 / 4, against their mass, rho pi d^3 / 6, which falls as the finest go first (kappa: kappa(t) / kappa(0), for the
// march and the shadows; so the grid's dust times kappa stops what the grains left stop). D_MIN chosen, 1.25
// micrometres, so that at the blow the grains' extinction for their mass is that of 5 micrometre grains, the size
// kappa is taken at for every dust (below)
const ICE_EVAP = (() => {
  const T = 20, RH = 0.5, Dv = 2.5e-5, k = 0.0257, L = 2.45e6, D_MIN = 1.25e-6, D_FINE = 20e-6, N = 192;
  const rhoS = c => 610.94 * Math.exp(17.625 * c / (c + 243.04)) * 0.018015 / (8.314 * (c + 273.15)), rhoA = RH * rhoS(T);
  let lo = -20, hi = T;
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (k * (T - m) > L * Dv * (rhoS(m) - rhoA)) lo = m; else hi = m; }
  const Td = (lo + hi) / 2, K = 8 * Dv * (rhoS(Td) - rhoA) / 1000;
  const cm = t => { const s2 = K * t, a = Math.max(D_MIN, Math.sqrt(s2)); if (a >= D_FINE) return [0, 0]; let C = 0, M = 0; const h = (D_FINE - a) / N; for (let i = 0; i < N; i++) { const d0 = a + (i + 0.5) * h, w = d0 ** -3.5 * Math.max(0, d0 * d0 - s2); C += w; M += w * Math.sqrt(Math.max(0, d0 * d0 - s2)); } return [C, M]; };
  const [C0, M0] = cm(0);
  return { K, Td, tau: D_FINE ** 2 / K, left: t => (t <= 0 ? 1 : cm(t)[1] / M0), kappa: t => { if (t <= 0) return 1; const [C, M] = cm(t); return M > 0 ? C / M / (C0 / M0) : 1; } };
})();
// (the grains' own density: mineral dust's, wood's cell wall, ice; kappa below)
const rhoOf = material => (/^ice/i.test(material) ? 917 : /wood|oak|pine|timber/i.test(material) ? 1500 : 2500);
const kappaOf = material => 3 * 2 / (2 * rhoOf(material) * 5e-6);
// where the fines thrown on out of a target's far face stop: they leave with the pieces the ball pushes out of it, at about
// the ball's speed, and the air stops them within their stopping distance (Stokes's drag corrected for the grain's
// Reynolds number, C_D = 24 / Re (1 + 0.15 Re^0.687), Schiller and Naumann, as in Clift, Grace and Weber, Bubbles, Drops
// and Particles, 1978, ch. 5; air at 20 C, mu 1.81e-5 Pa s, 1.204 kg/m^3): a 5 micrometre grain of porcelain thrown at
// 45 m/s stops in 5 mm, within 0.7 ms (its relaxation time rho d^2 / 18 mu, 0.18 ms), a 20 micrometre one in 60 mm. Over
// the fines' sizes (the mass finer than d as d^0.5 up to D_FINE, JOINTS), the mean of where they stop and its spread:
// { mean, sd } (m from the face). The plate's ball out at 41 m/s: 13 mm and 16 mm; the ice's at 36 m/s: 4 mm and 5 mm
const MU_AIR = 1.81e-5, RHO_AIR = 1.204;
const stopAt = (v0, rhoP) => {
  const stop = d => { const tp = rhoP * d * d / (18 * MU_AIR), h = tp / 400; let v = v0, x = 0; while (v > 1e-3 * v0) { v -= v / tp * (1 + 0.15 * (RHO_AIR * v * d / MU_AIR) ** 0.687) * h; x += v * h; } return x; };
  let s1 = 0, s2 = 0; const N = 64;
  for (let k = 0; k < N; k++) { const u = (k + 0.5) / N, x = stop(JOINTS.D_FINE * u * u); s1 += x; s2 += x * x; }
  const mean = s1 / N; return { mean, sd: Math.sqrt(Math.max(0, s2 / N - mean * mean)) };
};
const WEIGHT = 9.81 / 1.204;
const G_HG = 0.7, EVEN = 0.6;
// (multiple scattering as light through a shallower shadow: its transmittance raised to MS_B, one octave of the
// approximation in Wrenninge, Kulla and Lundqvist, Oz: The Great and Volumetric, SIGGRAPH 2013 Talks; 0.5 chosen)
const MS_B = 0.5;
// (the scene's depth, as drawn before the see-through things: one node for every volume, so the frame's depth is copied
// once a render and held in one texture. three's viewport textures keep a copy of their own for each node, and a node
// in each volume's material held nine full-size multisampled depth copies, about 250 MB at 1920 x 1080)
const sceneDepth = viewportDepthTexture();
// (the room's light on the dust from all round, as a share of its colour: the HDRI's and the walls' light, chosen to
// match a matte card in the shade of the set)
const AMBIENT = 0.06;
// grit: restitution, the share of its speed along the floor kept at the bounce, sizes (m) (chosen; ice's finer, 0.1-0.5
// mm, chosen: ice crushed under a blow is a powder of fine grains, white as snow, not a mineral's sand)
const E_REST = 0.4, KEEP = 0.6, GRIT_SIZE = [0.0003, 0.0015], GRIT_SIZE_ICE = [0.0001, 0.0005];
// how many grains: the grit's mass from the dust's, by the power law the fines' share comes from (Turcotte 1986, D = 2.5:
// the mass finer than d goes as d^(3 - D)), the grains between d0 and d1 being 1 - (d0/d1)^0.5 of what is finer than d1
// and the fines in the air (under 20 um) (20 um / d1)^0.5 of it; each grain a sphere of its size, the sizes d0 + (d1 -
// d0) u^2 as drawn below; at most the counts the page drew before (1,200, 2,500 for a wall), what the frame can carry
const gritCount = (airKg, rho, [d0, d1]) => {
  const e = 3 - JOINTS.D, ratio = (1 - (d0 / d1) ** e) / (JOINTS.D_FINE / d1) ** e;
  let vol = 0; for (let k = 0; k < 64; k++) { const u = (k + 0.5) / 64, d = d0 + (d1 - d0) * u * u; vol += Math.PI / 6 * d ** 3 / 64; }
  return Math.round(airKg * ratio / (rho * vol));
};

// the lights' light at a place: [{ dir (unit, toward the light), E (rgb: what it puts on a small sphere there) }], from the
// scene's spot, area and directional lights (the hemisphere's and the environment's go in AMBIENT), strongest first
function lightsAt(THREE, scene, at) {
  const out = [], P = new THREE.Vector3(...at), lp = new THREE.Vector3(), tp = new THREE.Vector3(), n = new THREE.Vector3();
  scene.updateMatrixWorld(true);
  scene.traverse(o => {
    if (!o.isLight || !o.visible) return;
    if (o.isSpotLight) {
      o.getWorldPosition(lp); o.target.getWorldPosition(tp);
      const d = P.clone().sub(lp), r = d.length(); d.divideScalar(r);
      const axis = tp.clone().sub(lp).normalize(), c = d.dot(axis), c0 = Math.cos(o.angle), c1 = Math.cos(o.angle * (1 - o.penumbra));
      const x = Math.min(1, Math.max(0, (c - c0) / Math.max(c1 - c0, 1e-6))), spot = x * x * (3 - 2 * x);
      const e = o.intensity * spot / (r * r);
      if (e > 1e-4) out.push({ dir: d.negate().toArray(), E: [o.color.r * e, o.color.g * e, o.color.b * e], kind: 'spot', at: lp.toArray(), axis: axis.toArray(), cone: [c0, c1], I: [o.color.r * o.intensity, o.color.g * o.intensity, o.color.b * o.intensity] });
    } else if (o.isRectAreaLight) {
      o.getWorldPosition(lp); n.set(0, 0, -1).applyQuaternion(o.getWorldQuaternion(new THREE.Quaternion()));   // (a light's -z faces where it looks)
      const d = P.clone().sub(lp), r = d.length(); d.divideScalar(r);
      const e = o.intensity * o.width * o.height * Math.max(0, d.dot(n)) / (r * r);
      const I = o.intensity * o.width * o.height;
      if (e > 1e-4) out.push({ dir: d.negate().toArray(), E: [o.color.r * e, o.color.g * e, o.color.b * e], kind: 'area', at: lp.toArray(), axis: n.toArray(), I: [o.color.r * I, o.color.g * I, o.color.b * I] });
    } else if (o.isDirectionalLight) {
      o.getWorldPosition(lp); o.target.getWorldPosition(tp);
      const d = lp.clone().sub(tp).normalize(), e = o.intensity;
      out.push({ dir: d.toArray(), E: [o.color.r * e, o.color.g * e, o.color.b * e], kind: 'directional' });
    }
  });
  return out.sort((a, b) => (b.E[0] + b.E[1] + b.E[2]) - (a.E[0] + a.E[1] + a.E[2]));
}

// the edge noise, made once for every grid: a tiling 3D texture of smooth value noise (16 lattice cells across 64 texels,
// quintic between them), four independent channels: three for the warp, one for the detail. Read filtered, one fetch
// for each of the three it is read at, in place of five evaluations of Perlin noise a sample of the march
let NOISE = null;
function noiseTexture(THREE) {
  if (NOISE) return NOISE;
  const N = 64, L = 16, S = N / L, lat = new Float32Array(L * L * L * 4);
  let r = 0x2545f491;
  for (let i = 0; i < lat.length; i++) { r ^= r << 13; r ^= r >>> 17; r ^= r << 5; lat[i] = (r >>> 0) / 4294967296; }
  const q = t => t * t * t * (t * (t * 6 - 15) + 10), data = new Uint8Array(N * N * N * 4);
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const gx = x / S, gy = y / S, gz = z / S, x0 = Math.floor(gx), y0 = Math.floor(gy), z0 = Math.floor(gz);
    const fx = q(gx - x0), fy = q(gy - y0), fz = q(gz - z0), o = ((z * N + y) * N + x) * 4;
    for (let c = 0; c < 4; c++) {
      const at = (i, j, k) => lat[((((z0 + k) % L) * L + ((y0 + j) % L)) * L + ((x0 + i) % L)) * 4 + c];
      const a = at(0, 0, 0) + (at(1, 0, 0) - at(0, 0, 0)) * fx, b = at(0, 1, 0) + (at(1, 1, 0) - at(0, 1, 0)) * fx;
      const d = at(0, 0, 1) + (at(1, 0, 1) - at(0, 0, 1)) * fx, e = at(0, 1, 1) + (at(1, 1, 1) - at(0, 1, 1)) * fx;
      const u = a + (b - a) * fy, v = d + (e - d) * fy;
      data[o + c] = Math.round((u + (v - u) * fz) * 255);
    }
  }
  const t = new THREE.Data3DTexture(data, N, N, N);
  t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true;
  return (NOISE = t);
}

export function createSmokeDust(THREE, renderer, scene, { station, material, events = [], ballDir = [1, 0, 0], stopped = false, exitSpeed = null, dx: dx0 = 0.035, bounds = null, kick: kick0 = null, maxMass = TOTAL_MAX, grit: nGrit = null, joints = null, pieces = null }) {
  const c = station.centre, T = station.target, dx = bounds?.dx ?? dx0;
  // (the density, kg/m^3, above which the edge noise no longer wears it: an optical depth of one over two cells, chosen)
  const KAPPA = kappaOf(material), D_REF = 1 / (KAPPA * 2 * dx);
  const lo = bounds?.lo ?? [c[0] - 0.45, Math.max(0, c[1] + T.min[1] - 0.35), -0.55], hi = bounds?.hi ?? [c[0] + 0.95, c[1] + T.max[1] + 0.55, 0.55];
  const n = [0, 1, 2].map(k => Math.max(4, Math.round((hi[k] - lo[k]) / dx)));
  const sim = createSmoke(renderer, { nx: n[0], ny: n[1], nz: n[2], dx, origin: lo, buoyancy: 0, weight: WEIGHT, openTop: true, iterations: 14 });
  const NX = n[0], NY = n[1], NZ = n[2], NC = NX * NY * NZ;
  // the bursts: one a crack (or break) event, its share of the damaged mass, pushed along the ball's line and outward
  const bursts = [];
  const hit = events.find(e => e.kind === 'hit');
  // (kick: the speed the dust is thrown at; a set piece pressed slowly gives its own, a puff out of its cracks)
  const blow = hit?.speed ?? 20, kick = kick0 ?? Math.min(blow * 0.2, 8);
  // (a ball that stops in its target, the oak end-on, crushes a crater round itself in solid wood: what it crushes comes
  // back out of the crater's mouth, the struck face, thrown back toward the gun and out round it, each crack's dust out
  // along its own side of the ball's line. A ball that goes through throws it on, after the ball and away from the hit)
  const FINES_M = finesOf(material), BURST_M = burstMaxOf(material);
  // (a burst's place and velocity are three numbers each; an event's p longer than that, or a view of a longer array, would
  // overrun the grit's fill below: warned once, so it is known whether it happens)
  let warned = false;
  // (a set piece's wall, where it stands before it is struck: its half thickness along the ball's line, and whether a
  // place is inside it, 1 cm round)
  const wall = station.set?.size ? { half: station.set.size[2] / 2, size: station.set.size } : null;
  // (a station's target, not a set piece: its extent along the ball's line about its centre, from its box)
  const slab = !station.set && T?.min ? (() => { const ext = [T.min, T.max].map(m => m.reduce((a, q, k) => a + q * ballDir[k], 0)); return { lo: Math.min(...ext), hi: Math.max(...ext), mid: (ext[0] + ext[1]) / 2 }; })() : null;
  // (a target's crack: its dust comes out of the target's face nearer to it along the ball's line, the struck face (the
  // crushed zone, thrown back off it: centred clear of the face by the burst's radius) or the far one (thrown on after
  // the ball: a sheet on the face, centred where its fines stop, stopAt, at the ball's speed out of the target
  // (exitSpeed, else the blow's), FAR_CLEAR below; across the ball's line the crack's own radius, as on the struck face
  // (chosen: twice the crack's size, 3.5-9 cm), the face it comes out of being that wide, and along it half a cell, the
  // grid's finest: the fines' own spread there, 5-16 mm, is under a cell); a stopped ball's all from the struck face,
  // out of its crater. Put in at the crack itself, inside a target 3 cm thick in cells
  // 3.5 cm across, it sat on both faces at once, drawn as a layer over them (and over the ball in its crater), the puff as
  // big as the slab from its first frame; centred clear of the far face by the burst's radius (3.5-9 cm), it stood round
  // the ball as the ball came out, and the ball ran inside it for 2 ms. base: the place it is moved from; p: the crack's
  // own; v, its velocity, turned to leave the face it comes out of (changed in place)) -> { at, radius, axis, axisRadius }
  // FAR_CLEAR: the grid draws its dust by linear steps between cell centres, so a sheet half a cell thick is drawn on the
  // struck face too when its centre is nearer that face than a cell and 1.5 of its radii: 0.6 % of its peak there at
  // most, over the grid's offsets (4.6 % at one radius, 25 % at half), and the targets (18-37 mm along the ball's line)
  // are thinner than a cell (35 mm). Where the fines stop (the plate 13 mm past its far face, the ice 4 mm) is nearer
  // than that, and the sheet is put at that distance instead: 25-29 mm past the far face (the grid's limit, not
  // measured)
  const far = slab && !stopped ? stopAt(exitSpeed ?? blow, rhoOf(material)) : null, RA_FAR = 0.5 * dx, FAR_CLEAR = dx + 1.5 * RA_FAR;
  const outOfSlab = (base, p, radius, v) => {
    const d = p.reduce((a, q, k) => a + (q - c[k]) * ballDir[k], 0), back = stopped || d < slab.mid;
    const face = back ? slab.lo - radius : Math.max(slab.hi + far.mean, slab.lo + FAR_CLEAR), vd = v.reduce((a, q, k) => a + q * ballDir[k], 0);
    const d0 = base.reduce((a, q, k) => a + (q - c[k]) * ballDir[k], 0);
    for (let k = 0; k < 3; k++) v[k] += ((back ? -1 : 1) * Math.abs(vd) - vd) * ballDir[k];
    const at = base.map((q, k) => q + (face - d0) * ballDir[k]);
    return back ? { at, radius } : { at, radius, axis: ballDir, axisRadius: RA_FAR };
  };
  const inWall = q => wall && Math.abs(q[0] - c[0]) <= wall.size[0] / 2 + 0.01 && q[1] >= -0.01 && q[1] <= wall.size[1] + 0.01 && Math.abs(q.reduce((a, x, k) => a + (x - c[k]) * ballDir[k], 0)) <= wall.half + 0.01;
  const three = (b, kind) => { if (!warned && (b.at?.length !== 3 || b.velocity?.length !== 3)) { warned = true; console.warn(`smokedust ${station?.id ?? material}: a ${kind} burst's at has ${b.at?.length} components and its velocity ${b.velocity?.length}, not 3`); } };
  for (const e of events) {
    if (!['crack', 'break', 'crumble', 'shatter', 'split'].includes(e.kind) || !(damaged(e) > 0)) continue;
    // (a wall whose joints are given: its mortar's dust comes from them, below, and its cracks' events give none)
    if (joints && e.material === 'mortar') continue;
    const out = hit ? [e.p[0] - hit.p[0], e.p[1] - hit.p[1], e.p[2] - hit.p[2]] : [0, 0, 0];
    if (stopped && hit) { const a = out[0] * ballDir[0] + out[1] * ballDir[1] + out[2] * ballDir[2]; for (let k = 0; k < 3; k++) out[k] -= a * ballDir[k]; }
    const l = Math.hypot(...out) || 1;
    const v = [0, 1, 2].map(k => ballDir[k] * kick * (stopped ? -0.6 : 0.7) + out[k] / l * kick * 0.5);
    let at = stopped && hit ? [0, 1, 2].map(k => hit.p[k] - ballDir[k] * 0.02 + out[k] / l * Math.min(0.02, l)) : e.p;
    // (a wall whose joints are given: a brick's break by its broken faces, as its joints, below)
    const mass = joints ? 2 * (e.size ?? 0.02) ** 2 * JOINTS.DEPTH / 2 * JOINTS.RHO_B * CRUSH_FINES : Math.min(damaged(e) * FINES_M, BURST_M);
    const radius = Math.max(0.035, Math.min(0.09, (e.size ?? 0.02) * 2));
    // (a target's crack: out of the face nearer to it, outOfSlab above)
    let sheet = null;
    if (!joints && slab) { const o = outOfSlab(stopped && hit ? at : e.p, e.p, radius, v); at = o.at; if (o.axis) sheet = { axis: o.axis, axisRadius: o.axisRadius }; }
    // (a brick broken while it still stands in the wall: its dust comes out where the ball broke it, on the struck face,
    // clear of it by the burst's radius and thrown back off it, not inside the wall, where the grid (its cells as thick
    // as the wall) would carry it through the wall's far face and draw it there before anything had opened)
    if (joints && wall && inWall(e.p)) {
      const d = e.p.reduce((a, q, k) => a + (q - c[k]) * ballDir[k], 0), vd = v.reduce((a, q, k) => a + q * ballDir[k], 0);
      at = e.p.map((q, k) => q - (d + wall.half + radius) * ballDir[k]);
      for (let k = 0; k < 3; k++) v[k] -= (vd + Math.abs(vd)) * ballDir[k];
    }
    bursts.push({ t: e.t, at, radius, ...sheet, mass, velocity: v, share: 0, capped: !joints });
    three(bursts[bursts.length - 1], e.kind);
  }
  // (the cap, TOTAL_MAX, is on the cracks' share-of-damage dust; a wall's joints and breaks give theirs by their faces)
  const total = bursts.reduce((a, b) => a + (b.capped ? b.mass : 0), 0);
  if (total > maxMass) for (const b of bursts) if (b.capped) b.mass *= maxMass / total;
  // (the joints' dust, binned a solver step and 15 cm (chosen) together: fewer bursts than the cracks they replace; each
  // carries its mortar as the grid's second scalar too (its temperature, a passive tracer here: no buoyancy, no
  // cooling), so the mortar's share of the dust is known wherever it goes, for the colour)
  if (joints?.length) {
    // (joints a brick: each joint parts two of the wall's pieces)
    const nJ = 2 * joints.length / Math.max(1, pieces ?? joints.length);
    const bins = new Map();
    // (each joint's dust comes out of the face it opened at, from the time it opened there until it has opened wide
    // (tools/solids/wreck-joints.mjs): in RELEASE pieces, at its opening, half way and when wide, each where its open end
    // is then; binned with the pieces that come out the same way at the same step nearby. Joints let go unevenly: each
    // joint's share drawn from an exponential spread about the mean, by a hash of its index (chosen: a crack's mortar comes
    // away in clumps, some joints near none, a few three times the mean), scaled so the wall's total stays as it was)
    const RELEASE = 3, uneven = joints.map((_, i) => -Math.log(1 - hashUnit(i * 7919 + 17) * 0.999));
    const unevenMean = joints.reduce((a, j, i) => a + j[4] * uneven[i], 0) / joints.reduce((a, j) => a + j[4], 0);
    joints.forEach(([t, x, y, z, area, vx, vy, vz, nx = 0, ny = 0, nz = 0, tw = t, xw = x, yw = y, zw = z], i) => {
      const massJ = area * JOINTS.DEPTH / 2 * (JOINTS.RHO_B + JOINTS.RHO_M) * CRUSH_FINES * uneven[i] / unevenMean;
      for (let q = 0; q < RELEASE; q++) {
        const u = RELEASE > 1 ? q / (RELEASE - 1) : 0, tq = t + (tw - t) * u, pq = [x + (xw - x) * u, y + (yw - y) * u, z + (zw - z) * u], mass = massJ / RELEASE;
        const key = [Math.floor(tq * 240), Math.floor(pq[0] / 0.15), Math.floor(pq[1] / 0.15), Math.floor(pq[2] / 0.15), Math.round(nx), Math.round(ny), Math.round(nz)].join();
        const b = bins.get(key) ?? bins.set(key, { t: tq, m: 0, n: 0, nv: 0, a: 0, p: [0, 0, 0], v: [0, 0, 0], o: [0, 0, 0] }).get(key);
        b.m += mass; b.n += 1 / RELEASE; b.nv++; b.a += area; b.t = Math.min(b.t, tq);
        for (const [k, w] of pq.entries()) b.p[k] += w * mass;
        for (const [k, w] of [vx, vy, vz].entries()) b.v[k] += w;
        for (const [k, w] of [nx, ny, nz].entries()) b.o[k] += w * mass;
      }
    });
    for (const b of bins.values()) {
      const radius = Math.max(0.035, Math.min(0.09, Math.sqrt(b.a) / 2)), rc = Math.max(radius / dx, 0.5), vBlob = Math.PI ** 1.5 * (rc * dx) ** 3;
      // (the air its bricks drag: their added mass's share for these joints, as a speed over the burst's blob of air)
      const push = Math.min(1, ADDED * BRICK_V * b.n / nJ / vBlob);
      const amp = b.m / dx ** 3 / (Math.PI ** 1.5 * rc ** 3);
      const share = JOINTS.RHO_M / (JOINTS.RHO_B + JOINTS.RHO_M);
      // (out of the face its joints opened at: centred clear of it by its radius (chosen: the face then holds a third of
      // the blob's peak, the wall's cells behind it next to none), and its bricks' speed across the face turned outward,
      // the way the dust can go: the joint is shut behind it)
      const on = Math.hypot(...b.o), o = on > 0 ? b.o.map(q => q / on) : null;
      const at = b.p.map((q, k) => q / b.m + (o ? o[k] * radius : 0)), v = b.v.map(q => q / b.nv * push);
      // (and moved along the face by up to half a cell each way, by a hash of the burst: the bins, 15 cm, and the courses,
      // 7.5 cm, fall on the grid's own lattice, so their blobs, about a cell across, printed it as rows of soft squares. A
      // place within its cell is as good as any for a bin's dust, already put at its mean over 15 cm. Chosen: one cell)
      const jit = [0, 1, 2].map(k => (hashUnit(bursts.length * 3 + k + 101) - 0.5) * dx), jn = o ? jit[0] * o[0] + jit[1] * o[1] + jit[2] * o[2] : 0;
      for (let k = 0; k < 3; k++) at[k] += jit[k] - (o ? jn * o[k] : 0);
      if (o) { const vn = v[0] * o[0] + v[1] * o[1] + v[2] * o[2]; for (let k = 0; k < 3; k++) v[k] += (Math.abs(vn) - vn) * o[k]; }
      bursts.push({ t: b.t, at, radius, mass: b.m, temperature: amp * share, velocity: v, share });
      three(bursts[bursts.length - 1], 'joint');
    }
  }
  const queue = () => { for (const b of bursts) sim.inject(b); };
  queue();

  // ---- the lights, found once the room is built (when it is warmed or first shown): the two strongest shadowed through
  // the dust, the next two through a cheaper share of it
  const mid = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  const NL = 4, uDir = Array.from({ length: NL }, () => uniform(new THREE.Vector3(0, 1, 0))), uE = Array.from({ length: NL }, () => uniform(new THREE.Vector3(0, 0, 0)));
  // (and each light's own place, axis, cone and strength, for its light at each sample of the march: a spot's cone and
  // every light's fall-off with distance taken where the dust is, not at the box's middle. uLK: spot, area (0 or 1),
  // the cone's outer and inner cosines; a directional light's is the same everywhere)
  const uLP = Array.from({ length: NL }, () => uniform(new THREE.Vector3(0, 0, 0))), uLA = Array.from({ length: NL }, () => uniform(new THREE.Vector3(0, 0, -1)));
  const uLK = Array.from({ length: NL }, () => uniform(new THREE.Vector4(0, 0, 0, 1))), uLI = Array.from({ length: NL }, () => uniform(new THREE.Vector3(0, 0, 0)));
  // (lights 2 and 3 are shadowed by the shadow term of whichever of lights 0 and 1 lies nearer their way (x), as far as
  // the two ways agree (y): no march of their own)
  const uW = [uniform(new THREE.Vector2(0, 0)), uniform(new THREE.Vector2(0, 0))];
  let lit = false, lightList = [];
  const findLights = () => {
    lightList = lightsAt(THREE, scene, mid);
    for (let k = 0; k < NL; k++) {
      const L = lightList[k]; uDir[k].value.set(...(L?.dir ?? [0, 1, 0])); uE[k].value.set(...(L?.E ?? [0, 0, 0]));
      uLP[k].value.set(...(L?.at ?? [0, 0, 0])); uLA[k].value.set(...(L?.axis ?? [0, 0, -1]));
      uLK[k].value.set(L?.kind === 'spot' ? 1 : 0, L?.kind === 'area' ? 1 : 0, L?.cone?.[0] ?? 0, L?.cone?.[1] ?? 1);
      uLI[k].value.set(...(L?.I ?? L?.E ?? [0, 0, 0]));
    }
    for (const k of [2, 3]) { const a = uDir[k].value.dot(uDir[0].value), b = uDir[k].value.dot(uDir[1].value); uW[k - 2].value.set(b > a ? 1 : 0, Math.max(0, a, b)); }
    lit = true;
  };

  // ---- the shadow term: each cell's transmittance toward lights 0 and 1, marched through the grid (nearest cells, one
  // cell a step, to the grid's edge), after every step of the solver; the station's target and its table, where it has
  // them, are opaque in it (the set pieces' walls are not: they come down)
  const S = sim.buffers.scalars, SH = [instancedArray(NC, 'float'), instancedArray(NC, 'float')], SH_STEPS = Math.max(NX, NY, NZ);
  // (the dust's extinction for its mass now, against KAPPA: ice's falls as its finest grains evaporate, ICE_EVAP.kappa)
  const uKap = uniform(1);
  const toCell = v => v.map((x, k) => (x - lo[k]) / dx);
  const occ = [];
  if (!station.set && T?.min) occ.push([toCell(T.min.map((x, k) => c[k] + x)), toCell(T.max.map((x, k) => c[k] + x))]);
  if (station.stand?.kind === 'table') { const sz = station.stand.size ?? [0.3, 0.3], y = station.stand.top; occ.push([toCell([c[0] - sz[0] / 2, y - 0.02, c[2] - sz[1] / 2]), toCell([c[0] + sz[0] / 2, y, c[2] + sz[1] / 2])]); }
  const inBox = (q, [a, b]) => step(float(2.5), dot(step(vec3(...a), q).mul(step(q, vec3(...b))), vec3(1)));
  const shadowPass = SH.map((buf, k) => Fn(() => {
    const id = int(instanceIndex), i = id.mod(NX), j = id.div(NX).mod(NY), kk = id.div(NX * NY);
    const q = vec3(float(i).add(0.5), float(j).add(0.5), float(kk).add(0.5)).toVar(), tau = float(0).toVar(), tauO = float(0).toVar();
    Loop(SH_STEPS, () => {
      q.addAssign(uDir[k]);
      If(q.x.lessThan(0).or(q.y.lessThan(0)).or(q.z.lessThan(0)).or(q.x.greaterThanEqual(NX)).or(q.y.greaterThanEqual(NY)).or(q.z.greaterThanEqual(NZ)), () => { Break(); });
      tau.addAssign(S.element(int(q.x).add(int(q.y).mul(NX)).add(int(q.z).mul(NX * NY))).x);
      // (a solid in the way: an optical depth of 20, all the light stopped)
      for (const b of occ) tauO.addAssign(inBox(q, b).mul(20));
    });
    buf.element(id).assign(exp(tau.mul(uKap.mul(KAPPA * dx)).add(tauO).negate()));
  })().compute(NC));
  // (the density, both shadow terms and the mortar's tracer, packed after every step into one 3D texture of half floats,
  // read filtered: one fetch a sample of the march instead of 24 reads from the buffers)
  const vol = new THREE.Storage3DTexture(NX, NY, NZ); vol.type = THREE.HalfFloatType; vol.generateMipmaps = false;
  const packPass = Fn(() => {
    const id = instanceIndex;
    textureStore(vol, uvec3(id.mod(NX), id.div(NX).mod(NY), id.div(NX * NY)), vec4(max(S.element(id).x, 0), SH[0].element(id), SH[1].element(id), max(S.element(id).y, 0)));
  })().compute(NC);
  const shade = () => { if (lit) renderer.compute(shadowPass); renderer.compute(packPass); };

  // ---- the volume: a box over the grid, raymarched through the density
  // (a sample every half cell along the ray, the grid's own resolution (its field, read filtered, changes over a cell),
  // at most MAX_STEPS: 24 over the ray, as before, left 1.5 cells between samples at a station and one at the wreck, so a
  // sheet of dust a cell or two deep where the ray ends (on a wall's face, before the ball in its crater) took a sample
  // or two, and where each pixel's took them printed its jitter on the dust: grain, or the jitter's own pattern)
  const DS_MAX = 0.5 * dx, MAX_STEPS = 64, uSimT = uniform(0);
  // (the grid's walls and its top thin the dust over EDGE m: dust that spreads to a wall, where the room would carry it
  // on, fades out there, so the volume shows no bounds; the floor is the floor. Chosen: four cells, 12-30 cm)
  const EDGE = Math.min(0.3, Math.max(0.12, 4 * dx));
  const wallOf = p => smoothstep(0, EDGE, p.x.sub(lo[0])).mul(smoothstep(0, EDGE, float(hi[0]).sub(p.x))).mul(smoothstep(0, EDGE, p.z.sub(lo[2]))).mul(smoothstep(0, EDGE, float(hi[2]).sub(p.z))).mul(smoothstep(0, EDGE, float(hi[1]).sub(p.y)));
  // (the packed grid at a place: density, the shadow toward light 0, toward light 1; cell centres at (i + 0.5) dx, as the
  // texture's texels)
  const gridAt = p => texture3D(vol, p.sub(vec3(...lo)).div(vec3(NX * dx, NY * dx, NZ * dx)), 0);
  // (the noise at a place in lattice units: one feature a unit)
  const noiseTex = noiseTexture(THREE), noiseAt = x => texture3D(noiseTex, x.div(16), 0);
  // (drawn on the box's far faces only, without the depth test, each ray ending at the solid surface it meets: the
  // depth the scene has drawn so far, before the see-through things. So dust behind the target or the ball is hidden by
  // them, and each pixel is marched once, with the lens outside the box or in it)
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, side: THREE.BackSide, fog: false });
  const albedo = vec3(...(dustOf(material) ?? DUSTY.concrete)), mortarAlbedo = vec3(...MORTAR_DUST), mortared = !!joints?.length;
  // (where a wall's mortar is in the dust, its colour by the mortar's share of the dust there: the tracer over the density)
  const albedoAt = g => mortared ? mix(albedo, mortarAlbedo, saturate(g.w.div(g.x.max(1e-9)))) : albedo;
  // (light k at a place: a spot's intensity in its cone (smoothstep between its cosines, as three draws it) over the
  // distance squared, an area light's toward its face, a directional light's as it is. Its direction stays the one to
  // the box's middle, for the phase and the shadow term)
  const lightAt = (k, p) => {
    const d = p.sub(uLP[k]), r2 = dot(d, d).max(1e-4), dn = d.div(r2.sqrt()), K = uLK[k];
    const fs = smoothstep(K.z, K.w, dot(dn, uLA[k])), fa = dot(dn, uLA[k]).max(0);
    return vec3(uLI[k]).mul(mix(mix(float(1), fa.div(r2), K.y), fs.div(r2), K.x));
  };
  // (Henyey-Greenstein, times 4 pi: 1 for light scattered evenly)
  const hg = cosT => float(1 - G_HG * G_HG).div(pow(float(1 + G_HG * G_HG).sub(cosT.mul(2 * G_HG)), 1.5));
  const shadeNode = Fn(() => {
    const ro = cameraPosition, rd = normalize(positionWorld.sub(cameraPosition));
    const bmin = vec3(...lo), bmax = vec3(...hi);
    const t1 = bmin.sub(ro).div(rd), t2 = bmax.sub(ro).div(rd);
    const tSolid = getViewPosition(screenUV, sceneDepth, cameraProjectionMatrixInverse).length();
    const tmin = max(max(min(t1.x, t2.x), min(t1.y, t2.y)), min(t1.z, t2.z)).max(0), tmax = min(min(min(max(t1.x, t2.x), max(t1.y, t2.y)), max(t1.z, t2.z)), tSolid);
    const nS = clamp(tmax.sub(tmin).div(DS_MAX).ceil(), 1, MAX_STEPS), ds = tmax.sub(tmin).max(0).div(nS);
    const trans = float(1).toVar(), col = vec3(0).toVar();
    // (each light's phase toward the eye, the same along the ray, over pi as a matte surface's: the forward share
    // (Henyey-Greenstein; the scattering angle's cosine is the light's direction on the ray's) and the even share, the
    // light scattered many times)
    const phF = uDir.map(dir => hg(dot(rd, dir)).mul((1 - EVEN) / Math.PI)), phE = EVEN / Math.PI;
    // (each pixel's samples start at a fraction of a step: no slices. The fraction by interleaved gradient noise
    // (Jimenez 2014, Next Generation Post Processing in Call of Duty: Advanced Warfare, SIGGRAPH Advances in Real-Time
    // Rendering): neighbouring pixels take fractions spread evenly, so a thin layer a sample or two deep (dust just in
    // front of the ball in its crater) reads as an even veil, not white noise's grain)
    const jit = fract(float(52.9829189).mul(fract(dot(screenCoordinate.xy.floor(), vec2(0.06711056, 0.00583715)))));
    Loop(MAX_STEPS, ({ i }) => {
      If(float(i).greaterThanEqual(nS), () => { Break(); });
      const p = ro.add(rd.mul(tmin.add(ds.mul(float(i).add(jit))))), g = gridAt(p);
      const d0 = g.x.mul(wallOf(p));
      // (the edge noise only where there is dust: most of the box is clear air)
      If(d0.greaterThan(1e-6), () => {
        // (worn edges, below the grid's cells: two octaves of noise a cell across, read at a place warped by a slow noise
        // field five cells across (by up to most of a cell, so the shapes it cuts curl), take away thin dust, the thinner
        // the more, and leave the dense core, so the edges break into wisps; both drift with the station's time, not the
        // clock, so they scrub. Sizes chosen)
        const w = noiseAt(p.mul(1 / (5 * dx)).add(vec3(0, uSimT.mul(0.4), 0))).xyz.sub(0.5).mul(2 * 0.8 * dx);
        const pn = p.add(w).mul(1 / (1.1 * dx)).add(vec3(uSimT.mul(0.2), uSimT.mul(0.5), 0));
        const nz = noiseAt(pn).w.add(noiseAt(pn.mul(2.1).add(7.3)).w.mul(0.55)).div(1.55);
        const thin = saturate(float(1).sub(d0.div(D_REF)));
        const d = d0.mul(smoothstep(thin.mul(0.55), thin.mul(0.55).add(0.35), nz)).mul(float(1).add(thin.mul(0.6)));
        const a = float(1).sub(exp(d.mul(uKap.mul(KAPPA)).mul(ds).negate()));
        const s0 = g.y, s1 = g.z;
        const s2 = mix(float(1), mix(s0, s1, uW[0].x), uW[0].y), s3 = mix(float(1), mix(s0, s1, uW[1].x), uW[1].y);
        // (the forward share comes through the dust's own shadow, the light scattered many times through a shallower
        // one: transmittance to the power MS_B, so the shaded side of a puff is lit from inside it, not black)
        const sh = [s0, s1, s2, s3], L = sh.map((sk, k) => lightAt(k, p).mul(phF[k].mul(sk).add(pow(sk, MS_B).mul(phE)))).reduce((x, y) => x.add(y)).add(AMBIENT);
        col.addAssign(albedoAt(g).mul(L).mul(a).mul(trans));
        trans.mulAssign(float(1).sub(a));
      });
      If(trans.lessThan(0.01), () => { Break(); });
    });
    const alpha = float(1).sub(trans);
    return vec4(col.div(alpha.max(1e-4)), alpha);
  })();
  // (uFade: the dust thins away after the station's run, LINGER below)
  const uFade = uniform(1);
  m.colorNode = shadeNode.xyz; m.opacityNode = shadeNode.w.mul(uFade);
  // (it writes no normals for the AO: the surfaces behind the air keep theirs, app.js)
  m.userData.noNormals = true;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]), m);
  mesh.position.set(...mid);
  mesh.renderOrder = 7; mesh.frustumCulled = true; scene.add(mesh);

  // ---- grit: thrown from each burst (by its mass), an arc, one bounce, then at rest on the floor or the station's table
  // (none from wood: it is not ground to grains; its coarse debris are the splinters its station throws, solids/baked.js)
  const big = /brick wall|wreck|racking/i.test(material) || bounds, iceGrit = /^ice/i.test(material), band = iceGrit ? GRIT_SIZE_ICE : GRIT_SIZE;
  const gritByMass = gritCount(bursts.reduce((a, b) => a + b.mass, 0), iceGrit ? 917 : 2500, band);
  const NG = nGrit ?? (bursts.length && !/wood|oak|pine|timber/i.test(material) ? Math.min(big ? 2500 : 1200, gritByMass) : 0);
  const grounds = [{ y: 0, lo: [-1e9, -1e9], hi: [1e9, 1e9] }];
  if (station.stand?.kind === 'table') { const s = station.stand.size ?? [0.3, 0.3]; grounds.push({ y: station.stand.top, lo: [c[0] - s[0] / 2, c[2] - s[1] / 2], hi: [c[0] + s[0] / 2, c[2] + s[1] / 2] }); }
  const groundAt = (x, z, below) => { let y = 0; for (const g of grounds) if (x >= g.lo[0] && x <= g.hi[0] && z >= g.lo[1] && z <= g.hi[1] && g.y <= below + 1e-6) y = Math.max(y, g.y); return y; };
  let grit = null;
  if (NG) {
    const A = new Float32Array(NG * 4), B = new Float32Array(NG * 4), Cc = new Float32Array(NG * 4), D = new Float32Array(NG * 4);
    let s = (0x9e3779b9 ^ Math.round(c[0] * 1000 + c[2] * 7)) | 0;
    const rnd = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const cum = []; let acc = 0; for (const b of bursts) { acc += b.mass; cum.push(acc); }
    const g = 9.81;
    // (the time an arc from height y going up at vy takes to come down to height y1)
    const fall = (y, vy, y1) => (vy + Math.sqrt(Math.max(0, vy * vy + 2 * g * (y - y1)))) / g;
    let tFirst = Infinity;
    for (let i = 0; i < NG; i++) {
      const u = rnd() * acc; let b = bursts[bursts.length - 1]; for (let k = 0; k < bursts.length; k++) if (cum[k] >= u) { b = bursts[k]; break; }
      const p0 = b.at.map(x => x + (rnd() - 0.5) * b.radius), t0 = b.t + rnd() * 0.004;
      const sp = 0.3 + 0.7 * rnd(), v0 = b.velocity.map(x => x * sp + (rnd() - 0.5) * kick * 0.8);
      v0[1] += kick * 0.2 * (rnd() - 0.3);
      // (first flight: to the highest ground under where it comes down: the table if it comes down on it, else the floor)
      let y1 = 0, t1 = fall(p0[1], v0[1], 0);
      const tt = groundAt(p0[0] + v0[0] * fall(p0[1], v0[1], c[1]), p0[2] + v0[2] * fall(p0[1], v0[1], c[1]), p0[1]);
      if (tt > 0) { const ta = fall(p0[1], v0[1], tt); if (groundAt(p0[0] + v0[0] * ta, p0[2] + v0[2] * ta, p0[1]) === tt) { y1 = tt; t1 = ta; } }
      const x1 = p0[0] + v0[0] * t1, z1 = p0[2] + v0[2] * t1, vyl = v0[1] - g * t1, v1 = [v0[0] * KEEP, -vyl * E_REST, v0[2] * KEEP];
      // (the bounce: up and down again to the ground it bounced on, or off the table's edge to the floor)
      let t2 = 2 * v1[1] / g;
      if (groundAt(x1 + v1[0] * t2, z1 + v1[2] * t2, y1) !== y1) t2 = fall(y1, v1[1], 0);
      const size = band[0] + (band[1] - band[0]) * rnd() ** 2;
      // (four numbers each, written out: a longer place or velocity would overrun the last grain's slot)
      A.set([p0[0], p0[1], p0[2], t0], i * 4); B.set([v0[0], v0[1], v0[2], rnd() < (b.share ?? 0) ? -size : size], i * 4); Cc.set([x1, y1, z1, t0 + t1], i * 4); D.set([v1[0], v1[1], v1[2], t0 + t1 + t2], i * 4);
      tFirst = Math.min(tFirst, t0);
    }
    const sm = new THREE.SpriteNodeMaterial({ transparent: false, alphaTest: 0.5 });
    const aA = attribute('gA', 'vec4'), aB = attribute('gB', 'vec4'), aC = attribute('gC', 'vec4'), aD = attribute('gD', 'vec4');
    const uT = uniform(-1);
    {
      const t = uT, tf1 = clamp(t.sub(aA.w), 0, aC.w.sub(aA.w)), tf2 = clamp(t.sub(aC.w), 0, aD.w.sub(aC.w));
      const p1 = aA.xyz.add(aB.xyz.mul(tf1)).add(vec3(0, tf1.mul(tf1).mul(-4.905), 0));
      const p2 = aC.xyz.add(aD.xyz.mul(tf2)).add(vec3(0, tf2.mul(tf2).mul(-4.905), 0));
      const pp = mix(p1, p2, step(aC.w, t));
      sm.positionNode = vec3(pp.x, max(pp.y, 0.0004), pp.z);
      // (a grain of mortar carries its size negated: its colour below)
      // (ice's grains evaporate as its fines do, by the d-squared law: d^2 = d0^2 - K t, ICE_EVAP's K; the finest, 0.1 mm,
      // gone in 18 s, the largest in seven minutes)
      sm.scaleNode = iceGrit ? aB.w.abs().mul(step(aA.w, t)).mul(sqrt(max(float(1).sub(t.sub(aA.w).max(0).mul(ICE_EVAP.K).div(aB.w.mul(aB.w))), 0))) : aB.w.abs().mul(step(aA.w, t));
      const r2 = hash(instanceIndex.add(77)), r3 = hash(instanceIndex.add(1234));
      // (lit as a matte grain, a Lambertian sphere, by each of the four lights: its radiance averaged over its disk is
      // 2/3 rho E / pi at full phase, times [sin a + (pi - a) cos a] / pi at phase angle a, the angle between the light
      // and the eye seen from it (Lambert's law integrated over a sphere: Russell 1916, Astrophys. J. 43), so a grain lit
      // from behind is a dark speck and one lit from the eye's side is as pale as its dust; plus the room's light. Each
      // grain's own shade varies, 0.6-1.1 (chosen))
      const toEye = normalize(cameraPosition.sub(pp));
      const lambert = dir => { const ca = clamp(dot(dir, toEye), -1, 1), a = acos(ca); return a.sin().add(float(Math.PI).sub(a).mul(ca)).div(Math.PI); };
      const Eu = uE.map((E, k) => vec3(E).mul(lambert(uDir[k]))).reduce((x, y) => x.add(y)).mul(2 / 3);
      sm.colorNode = (mortared ? mix(albedo, mortarAlbedo, step(aB.w, 0)) : albedo).mul(mix(0.6, 1.1, r2)).mul(Eu.div(Math.PI).add(AMBIENT));
      const q = uv().sub(0.5).mul(2.0);
      sm.opacityNode = step(abs(q.x).add(abs(q.y).mul(mix(0.7, 1.6, r2))), 1.0);
      sm.rotationNode = r3.mul(6.28);
    }
    const spr = new THREE.Sprite(sm); spr.count = NG; spr.frustumCulled = false;
    spr.geometry = spr.geometry.clone();
    for (const [k, arr] of [['gA', A], ['gB', B], ['gC', Cc], ['gD', D]]) spr.geometry.setAttribute(k, new THREE.InstancedBufferAttribute(arr, 4));
    spr.visible = false; scene.add(spr);
    grit = { sprite: spr, material: sm, uT, first: tFirst };
  }

  const first = bursts.length ? Math.min(...bursts.map(b => b.t)) : Infinity, lastBurst = bursts.length ? Math.max(...bursts.map(b => b.t)) : 0;
  // after the station's last burst the dust hangs LINGER s, then thins away over FADE s and is no longer stepped (chosen:
  // each station's own shot is over within it; the next shot, a second or more on, shows the lab without the cloud,
  // where in the room it would have spread thin and sunk). The grit stays where it fell.
  const LINGER = 0.6, FADE = 0.4;
  // (ice: its fines evaporate, ICE_EVAP, from the first burst on (live: the first that comes))
  const iceEvap = /^ice/i.test(material);
  let evapFrom = first;
  const stepGrid = h => {
    if (iceEvap) { const t = sim.time - evapFrom, a = ICE_EVAP.left(t), b = ICE_EVAP.left(t + h); sim.U.dissipation.value = a > 0 ? (1 - b / a) / h : 1 / h; }
    sim.step(h, 1);
    if (iceEvap) uKap.value = ICE_EVAP.kappa(sim.time - evapFrom);
  };
  let liveOn = false, ms = 0;
  const STEP = 1 / 240, PER_FRAME = 6, CATCH = 1 / 30;
  const setGrit = t => { if (!grit) return; grit.uT.value = t; grit.sprite.visible = t >= grit.first; };
  const api = {
    mesh, sim, bursts: bursts.length, gritCount: NG, gritByMass, evaporates: iceEvap ? +ICE_EVAP.tau.toFixed(3) : null, airborneKg: bursts.reduce((a, b) => a + b.mass, 0), mortarKg: bursts.reduce((a, b) => a + (b.share ?? 0) * b.mass, 0), material: m, grit: grit?.sprite ?? null, gritMaterial: grit?.material ?? null, lights: () => lightList,
    // show the station's time t: step on to it, or replay to it
    setTime(t) {
      if (liveOn) return;
      setGrit(t);
      const t0 = performance.now(), fade = Math.min(1, Math.max(0, 1 - (t - lastBurst - LINGER) / FADE));
      uFade.value = fade;
      mesh.visible = t >= first && fade > 0;
      if (fade <= 0) { ms = 0; return; }
      if (!lit) findLights();
      // (a grid is reset only once it has run: before its first moment there is nothing to put back, and a reset uploads
      // every buffer of the grid)
      // (only a step back resets it: one that reset on a jump ahead was reset again every frame while it caught up, and
      // never did, for any jump of more than half a second: the wreck's grid stuck at its first 25 ms, 6 ms a frame)
      // (nor a step back of under a millisecond: the end shot is held at the run's end rounded, 4 microseconds before the
      // wreck's last frame, and the cut to it replayed the wreck's whole cloud)
      if (sim.time > 0 && t < sim.time - 1e-3) { sim.reset(); queue(); }
      if (t <= 0) { ms = performance.now() - t0; return; }
      let k = 0;
      const h0 = Math.min(CATCH, Math.max(STEP, (t - sim.time) / PER_FRAME));
      while (sim.time < t - 1e-7 && k < PER_FRAME) { const h = Math.min(h0, t - sim.time); stepGrid(h); k++; }
      if (k && mesh.visible) shade();
      uSimT.value = sim.time;
      ms = performance.now() - t0;
    },
    // live: a new run from its start; its bursts as its events come
    live(on) { liveOn = on; sim.reset(); evapFrom = on ? Infinity : first; uFade.value = 1; mesh.visible = on; if (grit) grit.sprite.visible = false; if (on && !lit) findLights(); if (on) shade(); else queue(); },   // (shaded at once: else the first frame shows the cloud the last run left)
    burst(e, tNow) {
      if (!['crack', 'break', 'crumble', 'shatter', 'split'].includes(e.kind)) return;
      const k = kick0 ?? Math.min((e.speed || 20) * 0.2, 8);
      evapFrom = Math.min(evapFrom, sim.time);
      const radius = Math.max(0.035, Math.min(0.09, (e.size ?? 0.02) * 2)), velocity = ballDir.map(x => x * k), o2 = slab ? outOfSlab(e.p, e.p, radius, velocity) : { at: e.p, radius };
      sim.inject({ ...o2, mass: Math.min(damaged(e) * FINES_M, BURST_M), velocity });
      void tNow;
    },
    stepLive(t) { const t0 = performance.now(); let k = 0; while (sim.time < t - 1e-7 && k < PER_FRAME) { stepGrid(Math.min(STEP, t - sim.time)); k++; } if (k) shade(); uSimT.value = sim.time; ms = performance.now() - t0; },
    get ms() { return ms; },
    // (for probes: the dust's optical depth along rays from eye toward each point, through the whole grid (no solid stops
    // them), read back from the GPU: nearest cells, half a cell a step)
    async opticalDepths(eye, points) {
      const s = (await sim.readback()).s, k = KAPPA * uKap.value, out = [];
      for (const q of points) {
        const d = q.map((x, i) => x - eye[i]), L = Math.hypot(...d), u = d.map(x => x / L); let tau = 0;
        for (let t = 0; t < L + 3; t += dx / 2) {
          const i = Math.floor((eye[0] + u[0] * t - lo[0]) / dx), j = Math.floor((eye[1] + u[1] * t - lo[1]) / dx), kk = Math.floor((eye[2] + u[2] * t - lo[2]) / dx);
          if (i >= 0 && j >= 0 && kk >= 0 && i < NX && j < NY && kk < NZ) tau += Math.max(0, s[2 * (i + NX * (j + NY * kk))]) * k * dx / 2;
        }
        out.push(tau);
      }
      return out;
    },
    // compile its passes and its material (under the loading bar): one step and back to the start
    warm() { sim.step(1e-4, 1); findLights(); shade(); sim.reset(); queue(); },
  };
  return api;
}
