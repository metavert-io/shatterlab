// SOLIDS: bake the plate station (tools/solids/lib.mjs; the target: tools/solids/targets.mjs)
//   node --import ./tools/register.mjs tools/solids/bake-plate.mjs [--ball-in file] [--dx m] [--t s]
import { bake } from './lib.mjs';
import { TARGETS } from './targets.mjs';
await bake(TARGETS['plate']());
