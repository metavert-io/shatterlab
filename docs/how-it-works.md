# How it works

What each target follows, what was checked against published measurements, and what does not fit. "Chosen" marks a number that was
picked, not measured.

## The line

A 50 mm steel ball of 0.514 kg leaves the cannon at 60 m/s and flies under gravity and air drag. Each station's solver takes it at
the plane in front of its target and hands it back behind; the next station gets that ball. The stations stand where it will be.

| station | the ball goes in at | and comes out at |
|---|---|---|
| annealed glass, 4 mm | 59.9 m/s | 55.1 |
| tempered glass, 6 mm | 55.0 | 51.8 |
| laminated glass, 3 + 0.76 + 3 mm | 51.8 | 47.3 |
| porcelain plate | 47.3 | 41.3 |
| ice, 30 mm | 41.3 | 35.5 |
| pine, on its side | 35.5 | 24.0 |
| oak, on its end | 24.0 | it stops |

Four targets are fired at on their own, at speeds chosen so that each failure shows: sheet aluminium 40 m/s (37.0 out), clay brick 15
(2.5), concrete paver 35 (10.3), brick wall 60.

## Glass

Cracks start at the hit and grow as polylines in time. The number of radial cracks, the angle of the cone, the branching and the
fragment size follow measured laws. The crack front's top speed, 1,510 m/s, is glass's measured terminal speed given to the model as
a cap. The faces of the network are the shards. They carry the ball's momentum, collide, and snap where a hard strike bends them
past 45 MPa.

| check | here | measured |
|---|---|---|
| radial cracks, 0.15 mm glass hit at 10.1 m/s | 11 | 11 (Vandenberghe et al. 2013) |
| their number grows as the square root of speed | 2.00 times from 10 to 40 m/s | 2 (the same) |
| tempered: pieces in the coarsest 50 x 50 mm | 101 | at least 40 (EN 12150-1) |
| tempered: the ten largest pieces | 5.9 g | at most 96.8 g (ANSI Z97.1-2015) |
| laminated: a 2.26 kg ball from 4 m | held | held (UN ECE R43) |
| laminated: energy to go through, 2.26 kg ball | 99-105 J or 117-124 J, by the way the sheet tears; the second has a factor set to this measurement | 90-144 J (Kida et al. 1990) |
| the bottle's burst pressure | 3.84 MPa | 2.8-4.0 MPa (Müller-Simon and Barklage-Hilgefort 1989) |
| momentum: the pieces have what the ball lost | to rounding | conservation |

Does not fit or was not checked: the ball held by laminated glass bounces back at about half its speed, more than the plastic's
damping should allow. The bottle's strength (40 MPa) is chosen, within the range for container glass.

## Porcelain, ice, wood, clay, concrete

Each is a solid of a few hundred thousand particles on a grid (the material point method) with damage that spreads where the
stretch passes the material's strength and takes its measured fracture energy. After one and a half to eight milliseconds what is left
is cut into pieces and handed to rigid bodies.

| check | here | measured or expected |
|---|---|---|
| concrete cylinder, crushed at 1/s | 50.3 MPa | 49.9 (EN 1992-1-1 C30/37 with the CEB-FIP rate factor) |
| concrete, split across | 5.65 MPa | 5.0 (EN 1992-1-1; Malvar and Ross 1998) |
| oak with its grain at 20 degrees | splits at 22.6 degrees | along the grain (Wood Handbook) |
| oak beam, bent until it breaks | 81 MPa | 105 (Wood Handbook): 23 % low |
| porcelain: how the pieces' masses are spread | a power law, exponent 0.43 | 0.1-0.7 (Kadono 1997) |
| wet clay where concrete cracks | dents, 97 % in one piece | |
| momentum: the target and its stand take what the ball lost | within 0.03 % | conservation |

Does not fit: `nothing_passes_through_the_stands`, see the README. A grain only a few degrees off the grid's own direction is followed
less well. The fine share of the ice's dust is chosen; no source was found.

## Brick, reinforced concrete, metal, paper

Bricks and concrete are pieces joined by bonds. A bond breaks in tension, compression or shear once its fracture energy is spent.
Reinforcing bars yield and stay bent, and slip in the concrete. Thin metal is a shell that yields, hardens and tears.

| check | here | measured |
|---|---|---|
| a 3.07 x 2.69 m brick wall pushed sideways, load at 0.69 per mille of drift | 108 kN | about 110 (Korswagen et al. 2020) |
| the same wall's first stiffness | 76 kN/mm | 110.4: 31 % soft |
| how it cracks | in steps through the joints, bricks last | the same |
| a bar pulled out of concrete, top bond stress | 13.75 MPa | 13.7 (fib Model Code 2010) |
| the can's collapse load | 1,066 N | 1,031 ± 24 (Wedrychowicz et al. 2023) |
| a ball's dent in a clamped 1 mm aluminium panel | 1.05 mm | 1.15 (Shi et al.) |
| tearing 5754-H111 aluminium | 74 kJ/m² on 1 mm triangles | 63 (Abdellah et al. 2023); it depends on the mesh |
| cotton, trouser tear | 7.4 N on a 4 mm mesh, 11.4 on 3 mm | 11.3 (Lakshmaiya et al. 2024) |
| **paper**, trouser tear | **0.21 N** | 0.55: fails |
| **cardboard**, trouser tear | **0.20-0.32 N** | 1.8: fails |

Why paper and cardboard fail: the model opens a tear when the pull at its tip passes a limit, and in a stiff sheet that pull also
holds the sheet's own bending forces. It needs a measure of the energy a tear frees, which is not built.

## Fired live

The same solvers run in the page, on coarser cells: 5 mm instead of 4 for concrete, 5 instead of 3.5 for ice, 6 instead of 4 for
clay, 3 instead of 2 for porcelain, 6.4 instead of 3.2 for pine and 5 instead of 2.5 for oak, with about half the particles in
each. So a live shot breaks into fewer pieces than the recorded one. Where the graphics card can't keep up with the slow motion
asked for, the break runs slower still, and the time shown is the solver's own.

Once the pieces have come apart they fly on as rigid bodies. They land on the floor and the stand, and do not collide with each
other. What was crushed shrinks away to nothing as it falls (chosen).

The live wall's bonds are 64 times softer and 8 times weaker, so that it can take longer steps: an impact breaks about the same
bonds, a slow load would not be right. Tempered pieces do not collide with each other either. The bottle, the press, the tears
and the wrecking ball are recorded only.

## What is only drawn

The lab, its hardware, lights, haze and lens are drawn. The inside of each material (the oak's pores, the stones in the concrete, the
bisque under the glaze) is drawn on the broken faces, not simulated. Dust and small chips take their amount and place from what
the solvers crushed, and their finest sizes are chosen.
