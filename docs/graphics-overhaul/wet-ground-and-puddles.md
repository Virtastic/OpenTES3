# Wet ground and puddles (roadmap step 10, OT3-1250)

> **Copied from the branch `ot3-fan-b6-weather` (`0a01fc0a4`) by pass 347, so that the top 10 can be read in one place. In code there, off, never seen in the game.** Files and switches named below exist only on that branch, unless they are in this one as well. If the branch is merged, its version of this note wins.

In code on 2026-12-22, off by default, mid and high tier. Two switches: `?wetground=1` (`[Shaders] web wet ground`) and `?puddles=1`
(`web puddles`, brings the first with it); in the server's `[fx]` lists as `wetground` and `puddles`. Nothing here has been seen in the game yet:
the pictures so far are the real shader files over the retail land in a software renderer.

## What a player sees

- **Rain:** within a quarter of an hour of the game the ground darkens and gets a sheen. After a while water stands on roads, in ditches and on
  flat ground, with the rings of the drops near the player. All puddles are full after an hour of rain.
- **After it:** the ground dries over two hours, the puddles over five. They shrink from the edge and leave a dark rim.
- **Never:** on slopes (none from 7 degrees, all of it under 3), under roofs, awnings and bridges, indoors, under the sea, on ash, lava, sulphur, snow and ice.
- **Before:** everything shines like glass while it rains, also under a roof, and is dry seconds later.

## How it works

| part | where | what |
|---|---|---|
| how wet | `server/src/core/wetground.ts`, `components/sceneutil/wetground.hpp` | two levels per weather region over the world's clock: film and pools. The server saves them with the region's weather and adds `film` and `pools` to the `WorldWeather` it already sends. The engine counts on in between with the same numbers. A character with a sky of their own (a quest's ChangeWeather) has the ground of that sky |
| where | `esmterrain/storage.cpp`, `terrain/material.cpp` | how low a place lies among its neighbours, in the alpha of the land's vertex colours (unused until now; the same on both sides of a cell border); how well each ground texture holds water, by its name |
| the shape | `lib/material/wet.glsl` | four sizes of noise by the place in the world, each turned against the last: no grid, no repeat, no seam between tiles, the same for every player and on both renderers. The edge is never thinner than a pixel, so nothing shimmers; puddles fade out from 5,000 to 7,500 units, before the land turns into baked tiles (8,192) |
| roofs | `mwrender/raincover.cpp` | a map of 128 x 128 points, 64 units apart, of what stands above the ground, filled by rays straight down, the nearest first |

## Cost (computed, not measured)

- **GPU:** while wet, a pixel of ground reads the roof map four times and takes 4 noise values (16 hashes); a pixel of near water 6 more hashes for
  the rings. By instruction count 0.1 to 0.3 ms at 1080p on a card like the Arc A750. Dry: one comparison. Other objects outdoors: the four reads.
- **CPU:** at most 48 rays a frame while the map fills, 8 after, none while the ground is dry; 1,500 at once on an arrival in the rain, hidden by the
  loading screen after a teleport. The hollows: 16 height reads a vertex as land loads, with `?puddles=1` only.
- **Memory and network:** 32 KB of texture, sent again at most once a second and only when changed; two small numbers in a message that is sent anyway. One texture unit:
  the ground shader now binds 15 samplers of WebGPU's 16.

## Known limits

- Puddles lie on the land only. Paved plates that are meshes (Vivec, Mournhold, some of Balmora's steps) get the film, not the puddles.
- Mournhold is not a cell of the outer world: its roofs keep no rain off.
- A puddle mirrors the sky's colours, not the houses beside it.
- A roof's edge is soft over 64 units; a narrow beam may be missed or count as one point of roof.

## Checked and not checked

Checked on the host: the server's and the engine's numbers against each other, joins after the rain, the names of the ground textures, the syntax gate, and the
offline WGSL bake of every shader (1,393 of 1,393 translate). **Not seen in the game, no frame time measured.** The pictures are `wet-*` and `puddle-*` of s2009:
Suran's street in the rain, just after two hours of it, one and three hours later. They judge the look and the drying; a place first seen in rain
starts full, so the slow filling is only in the host tests, not in the pictures.
