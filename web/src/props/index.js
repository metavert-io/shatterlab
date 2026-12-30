// The lab's hardware as props, one module per item, for STAGE to drop into the set (stage/set.js) in place of its
// boxes. Every module: create(THREE, params) -> { group, dispose(), mounts, stats: { draws, tris }, ... } with the group's
// meshes in world coordinates, static ones already merged by material (set.js's merge can merge them further: each
// carries only position, normal and uv, indexed), moving ones flagged userData.moving. params.station is the item's
// lab.json station (or what the item needs); params.maps STAGE's photographed maps (shared/assets.js) where fetched;
// params.probes the page's reflection probes (ctx.probes, stage/probes.js; null or left out: none): every material takes
// them, the presses and the rack the probe nearest them, the stands and the cannon the line's blend.
//
//   press   (press-can, press-panel): + put(y) the platen's face at world y (set.js's moving handle), moving: [meshes]
//   racking (racking): the reaction frame, its cylinder, transducer and hoist; static
//   stand   (every line station but the floor's): T-slot extrusion, brackets, clamp blocks, jaws, pads, star knobs;
//           params.rail = lab.studio.rail
//   cannon  the air cannon and its carriage: params.cannon = lab.cannon, params.rail; + barrel (the aim's frame)
//   bottlePress (bottle): the burst-test rig round the bottle: the four-pillar frame and its table, the sealing head on the
//           crosshead, the test pump on the shelf: params.meta = the bake's meta (glass/bottle.js's M); + put(y, h, p) the
//           crosshead's underside at world y, the head's state (glass/head.js's headAt) and the water's pressure (Pa, for
//           the pump's gauge needle), sealingHead: true, moving: [meshes], mounts.hoses (the drip tray, the bottle and
//           the water stay the bottle module's)
//   wreck   (wreck): the ball's portal gantry, its back stays and the pivot's clevis, pin and thimble; static (the ball
//           and its line stay BONDS's)
//   camera  the high-speed camera on its tripod: params.at (the body's middle), params.aim; + mounts.lens, .display
//   tearFrame (tear-*): the sheet's frame, its thumb screws, the post and its foot (set.js's tear stations)
//   beamSupports (beam): the beam's two supports as the bake has them (params.supports: its meta.supports), their
//           pedestals and foot plates down to the drop tower's base plate (params.base: its top); for bonds/beam.js
// createFixtures(THREE, { mat, maps, probes }) -> { fresnel(light, opts), panel(light, opts) }: the light fixtures'
//   bodies, stage/fixtures.js's placement API (props/fixtures.js)
//
// Shared: geo.js (rounded-edge geometry), hardware.js (bolts, screws, fittings, welds), mats.js (materials with
// Daedala's wear layer), decals.js (the invented stickers).
import * as press from './press.js';
import * as racking from './racking.js';
import * as stand from './stand.js';
import * as cannon from './cannon.js';
import * as bottlePress from './bottlepress.js';
import * as wreck from './wreck.js';
import * as camera from './camera.js';
import * as tearFrame from './tearframe.js';
import * as beamSupports from './beamsupports.js';
export { createFixtures } from './fixtures.js';

export const props = { press, racking, stand, cannon, bottlePress, wreck, camera, tearFrame, beamSupports };
export { propMaterials } from './mats.js';
export { propDecals } from './decals.js';
