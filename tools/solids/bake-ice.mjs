// SOLIDS: bake the ice station (tools/solids/lib.mjs; the target: tools/solids/targets.mjs)
//   node --import ./tools/register.mjs tools/solids/bake-ice.mjs [--ball-in file] [--dx m] [--t s]
import { bake } from './lib.mjs';
import { TARGETS } from './targets.mjs';
await bake(TARGETS['ice']());
