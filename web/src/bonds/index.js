// BONDS' page module (README "The contract"): the brick wall (Daedala's bond network on rigid bodies), the sheet metal
// (Daedala's thin-shell solver; aluminium, or with params.material 'steel' a steel panel), the Press's can and steel panel
// (baked by press travel, with the platen's kinematics and the solver's load for a gauge: inst.press), a racked wall
// (the wall's module, with the ram's force), the reinforced concrete beam, and sheets torn by the ball (paper, cardboard,
// woven cotton). create() is synchronous; data and Rapier load in warm().
import { createWallStation, WALL_SOLVER } from './wall.js';
import { createSheetStation, SHEET_SOLVER } from './sheet.js';
import { createPressStation, PRESS_SOLVER } from './press.js';
import { createBeamStation, BEAM_SOLVER } from './beam.js';
import { createTearStation, TEAR_SOLVER } from './tear.js';

export const stations = [
  { ids: ['wall', 'racking', 'wreck'], solver: WALL_SOLVER, create: (ctx, params) => createWallStation(ctx, params) },
  { ids: ['sheet'], solver: SHEET_SOLVER, create: (ctx, params) => createSheetStation(ctx, params) },
  { ids: ['press-can'], solver: PRESS_SOLVER, create: (ctx, params) => createPressStation(ctx, params, 'can') },
  { ids: ['press-panel'], solver: PRESS_SOLVER, create: (ctx, params) => createPressStation(ctx, params, 'panel') },
  { ids: ['beam'], solver: BEAM_SOLVER, create: ctx => createBeamStation(ctx) },
  { ids: ['tear', 'tear-paper', 'tear-cardboard', 'tear-fabric'], solver: TEAR_SOLVER, create: ctx => createTearStation(ctx) },
];
