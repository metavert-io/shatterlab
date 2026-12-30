# Shatterlab

![A steel ball just through a pane of window glass in a metal frame: cracks run out from the hole to every edge and the first shards are coming loose](media/glass.jpg)

A materials lab with a high-speed camera, made with [Daedala](https://github.com/metavert-io/daedala) and shown live in three.js
WebGPU. An air cannon fires one 50 mm steel ball down a line of targets: three kinds of glass, porcelain, ice and wood. Metal,
clay, concrete and a brick wall get shots of their own. Each breaks in its own way, slowed down up to a thousand times, and the
clock runs both ways. Then you fire your own shot.

https://github.com/user-attachments/assets/84600c22-7d30-4dad-9108-327bdf784800

**See it live** at [demos.metavert.io/shatterlab](https://demos.metavert.io/shatterlab/index.html), in a browser with WebGPU, and
more about it at [metavert.io/3dweb/shatterlab](https://metavert.io/3dweb/shatterlab). The first visit downloads about 130 MB.

**The tour** is a little under three minutes. The bar at the bottom runs it either way. The breaks in it were computed
beforehand by the solvers below and are played back.
**Fire** computes the break in the page while you watch: pick one of the eleven targets, a ball of 25, 50 or 75 mm and a speed
from 10 to 60 m/s.
**Look round** by dragging, and walk the lab with W, A, S and D. There is no sound.

## What is simulated

| What | How |
|---|---|
| Window glass: the crack network growing from the hit, then the shards in flight and on the floor | `daedala/solvers/glass-cracks`, `glass-shards`, `glass-rigid` |
| Tempered glass, diced by the stress stored in it | the same three |
| Laminated glass: both plies cracked, held on a plastic sheet that stretches, holds or tears | `daedala/solvers/glass-laminate` |
| Porcelain, ice, pine, oak, wet clay and concrete: solids that crack where they are strained most, wood along its grain | `daedala/solvers/mpm-solid`, then `mpm-fragments` and rigid bodies |
| The brick walls and the reinforced concrete beam: bricks, mortar, concrete and bars held by bonds that carry stress and break | `daedala/solvers/bonds` with `daedala/solvers/rigid` |
| The sheet of aluminium, the drinks can and the steel panel in the press: thin metal that dents, folds and tears | `daedala/solvers/shell` |
| Paper, cardboard and cotton tearing | `daedala/solvers/cloth` |
| The bottle of water, pumped until it bursts | `daedala/solvers/glass-bottle`, `daedala/solvers/liquid`, drawn by `liquid-surface` |
| The dust | `daedala/solvers/smoke`, fed by what each break crushed |

On the line, the ball each target gives back is the ball the next one gets. It leaves the cannon at 60 m/s and stops in the end
of the oak board.

Drawn or chosen, not simulated: the lab, its lights and the cameras, and the look of each broken face.
[How it works](docs/how-it-works.md) has every check against measurements, passed and failed.

## Daedala features used

- **Solvers:** `daedala/solvers/glass-cracks`, `glass-shards`, `glass-rigid`, `glass-laminate`, `glass-bottle`, `mpm-solid`,
  `mpm-solid-materials`, `mpm-fragments`, `bonds`, `shell`, `cloth`, `rigid`, `smoke`, `liquid`, `liquid-surface`,
  `liquid-whitewater`.
- **Page nodes:** `daedala/nodes/broken-glass`, `fragments`, `wear`, `surface`.
- **Page modules:** `daedala/cache`.
- **Ops in its scenes:** `generate` and `assert` (the lab's layout and the checks), `fracture`.

## Pictures

![A steel ball buried in the end of an oak board held in a cast-iron vise, the wood split along its grain and splinters flying off](media/oak.jpg)

Oak hit on its end splits along the grain.

![A dark green wrecking ball swinging out of a brick wall between yellow steel posts, loose bricks tumbling to the floor in a cloud of dust](media/wall.jpg)

The wall comes apart at its mortar.

## Run it

Requirements: Node 22.18 or newer, and a browser with WebGPU (current Chrome or Edge, Safari 26 or later).

```sh
npm ci              # Daedala comes from GitHub, at the version in package.json
npm run data        # the recorded runs and the textures, from the live demo (about 150 MB to fetch, 258 MB on disk, each file checked)
npm run dev         # http://127.0.0.1:4493
npm run build       # the page, a static site in web/dist
npm test            # the scenes' checks: 85 pass, and one fails that is known (below)
```

### Bake it yourself

The recorded runs are not kept in the repository. To make them on your own machine instead of fetching them:

```sh
npm run assets                    # the photographed materials, from Poly Haven (needs ImageMagick)
node tools/props/ktx2.mjs         # packs them for the graphics card (needs basisu: brew install basis_universal)
npm run daedala -- project trust  # Daedala runs a project's scenes and bakes only once you trust it
npm run gauntlet                  # the line, station by station, the ball handed on, then the shots of their own
node tools/stage/first-load.mjs   # lists the files the page fetches before it opens, by opening it (npm run dev running)
```

A bake needs a GPU. Most stations take seconds to a few minutes; the oak board's splinters settling on the vise took 89 minutes
on a Mac mini. `tools/glass`, `tools/solids` and `tools/bonds` have one script a station, and each can be run alone.

## How it is laid out

| | |
|---|---|
| `scenes/lab.ts` | the lab as data: every station, its target, its stand and its shot; `npm run lab` writes it to `web/src/shared/lab.json` |
| `scenes/glass`, `solids`, `bonds`, `stage` | the checks `npm test` runs |
| `tools/glass`, `solids`, `bonds`, `stage` | the bakes, and the browser checks used while making it |
| `web/src/glass`, `solids`, `bonds` | how each family of targets is played back and run live. Code and data call the family a station's `role` |
| `web/src/stage`, `web/src/props` | the lab, its lights and hardware, the tour, firing and walking |

## Known limits

- One check fails: `nothing_passes_through_the_stands`. A piece of ice sinks 1.1 mm into its table as it tips over the edge, a few
  pine splinters go up to 2.8 mm into the floor for a moment as they land, and the brick starts 1.7 mm into its table.
- Paper tears at about 40 % of the force real paper needs, and cardboard at under 20 %. Cotton comes out right on a fine mesh.
- How much the concrete beam's bars yield scatters from one speed of the falling weight to the next: the greatest plastic strain is
  0.0005 to 0.015 between 5.5 and 7.1 m/s, and 0.012 to 0.035 between 7.8 and 10. The recorded 8 m/s was chosen for that.
- The first visit is heavy: besides the download, the page builds every station and compiles its materials before it opens. With
  nothing kept from an earlier visit that took 13 to 41 seconds in Chromium and 46 in WebKit on a Mac mini, by how busy the machine
  was; opened again, 9 seconds.
- A shot you fire is coarser than a recorded one, and live tempered glass falls without its pieces touching each other.
- It has been tried in Chromium and in WebKit, the engine inside Safari, on one Mac mini. It has not been tried in Safari itself,
  on a phone or on a slower laptop.

## Credits

The photographed materials and the studio light come from [Poly Haven](https://polyhaven.com), all CC0 (public domain):
[CREDITS.md](CREDITS.md) names each with its authors. The measurements the materials follow are cited in
[How it works](docs/how-it-works.md) and in the solvers. The lab is invented.

## Licence

MIT, copyright Metavert LLC: see [LICENSE](LICENSE).

Made with Daedala and Claude Code.
