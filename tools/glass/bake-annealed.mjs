// The annealed pane's bake (tools/glass/bake.mjs): node --import ./tools/register.mjs tools/glass/bake-annealed.mjs
import { bakeGlass } from './bake.mjs';
await bakeGlass('annealed', { kind: 'annealed', duration: 2.5 });
