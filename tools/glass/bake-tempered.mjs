// The tempered pane's bake (tools/glass/bake.mjs): node --import ./tools/register.mjs tools/glass/bake-tempered.mjs
import { bakeGlass } from './bake.mjs';
await bakeGlass('tempered', { kind: 'tempered', duration: 2.5 });
