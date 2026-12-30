// SOLIDS: bake the wood-side station (tools/solids/lib.mjs; the target: tools/solids/targets.mjs)
//   node --import ./tools/register.mjs tools/solids/bake-wood-side.mjs [--ball-in file] [--dx m] [--t s]
import { bake } from './lib.mjs';
import { TARGETS } from './targets.mjs';
await bake(TARGETS['wood-side']());
