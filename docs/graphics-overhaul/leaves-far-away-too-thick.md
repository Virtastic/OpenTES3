# Leaves far away stand too thick (pass 346)

OT3-1065, notes only, 2026-12-23. Ticket: OT3-3153. It answers two questions about hard leaves: does correcting the alpha of small mip levels help, and can alpha to coverage? The edge close by is in [`leaves-black-cards-and-soft-rim.md`](leaves-black-cards-and-soft-rim.md), alpha to coverage in [`renderer-msaa-alpha-test-foliage.md`](renderer-msaa-alpha-test-foliage.md).

**In short:** the correction exists already, and it is too strong. The engine raises a leaf's alpha by 25% for every mip level, so that cut-out leaves do not thin out with distance. The game's own textures do not thin out. So distant crowns, moss and ferns stand thicker and darker than the original's. One number mends it, at no cost a frame. It is a small gain, and it does nothing for the hard edge close by.

## What we have

`coveragePreservingAlphaScale` in `openmw/files/shaders/lib/material/alpha.glsl`: alpha × (1 + 0.25 × level), before the cut. `adjust coverage for alpha test = true` is the default and the page does not change it. Both renderers, every tier.

**Counted in the 49 plant textures of the retail files** (share of the picture that stands after the cut at 128, against the average alpha, which is what the original's blending shows):

| mip level | the files as they are, median | with today's 25% a level, median | worst tenth today |
|---|---|---|---|
| 1 | 1.01 | 1.03 | 1.17 |
| 2 | 1.01 | 1.14 | 1.28 |
| 3 | 1.05 | **1.25** | **1.49** |

The Bitter Coast crown (`tx_bc_leaves_02`) should cover 44% of its card. At level 3 it covers 59 to 61%.

**Drawn outside the game** (Bitter Coast, noon, from the game's files, screen 720 high; leaves of all kinds):

| distance | covered: original | today | with 6% a level | darker than the sky behind, today against the original |
|---|---|---|---|---|
| 2,000 to 3,000 | 63% | 66% | 63% | 5% |
| 4,000 to 5,000 | 65% | 74% | 67% | 13% |
| 6,000 to 7,000 | 45% | 55% | 48% | 23% |

This used the cut of 160, which only the two Bitter Coast trees have. With 128, as most plants have, today's excess is larger (78% against 65% at 4,000 to 5,000). At 1080 lines it is smaller (71% against 67% at 4,000 to 5,000): more pixels, so finer levels. **By eye** I could hardly tell the two versions apart in stills. It is a tone of the whole tree line, not a detail.

## The improvement

**0.1 instead of 0.25** in that one line. Average excess of 26 leaf textures at level 3:

| a level | cut 128 | cut 160 | thin things that are not plants (worst tenth of 249) |
|---|---|---|---|
| 0 | 4% | -12% | lose 31% |
| 0.06 | 13% | 1% | lose 15% |
| **0.1** | 17% | 6% | lose 6% |
| 0.25 (today) | 29% | 21% | gain 3% |

Zero would suit the trees but not chains, hair, dead branches and banners, which do thin out in the files.

| | |
|---|---|
| effort | one number; an hour with its test |
| frame time, memory, download | 0 on every tier |
| needs | engine image and a new WebGPU shader bake (the text of the shader changes, its keys do not) |
| risk | thin things a little thinner far away: look at chains and dead trees once. Shadow maps do not use this line (read) |
| multiplayer, licence | nothing |
| priority | **P3**, together with the next shader bake. Not for Christmas |

**Built, not baked, not seen; not for 1 January (decided 25 December):** 0.1 in that line, on `ot3-jan-next` only, together with OT3-3219; `ot3-january` has 0.25 again (`9aab6e7e0`). `leaves3153.test.ts` holds the number in both shader copies. It has no switch: by itself it makes the flicker of far leaves 3 to 7% worse ([`shimmer-far-away.md`](shimmer-far-away.md)), so it goes live only when `?calmleaves` is on for everybody on low and mid. Why no switch: a define would bake every cut-out shader twice, and the WebGPU frame block has no free place for a number (512 of 512 bytes). Before the two ship: a film of a tree line at 4,000 to 7,000 units, and chains, dead trees and the bare West Gash twigs far away (their textures keep 60 and 36% of their cover at levels 4 and 5; if they get too thin: raise more from level 4 on).

## Alpha to coverage: not a way for us

| | WebGL2 | WebGPU |
|---|---|---|
| can it work | no: with post-processing the scene is drawn with one sample | only with four samples, which are off, and with new shader modules |
| cost | - | four times the depth and colour memory of the scene and its bandwidth, on every pixel; not timed |
| low | no | no |

The second, blended pass for the rim (the other note) gives softer leaves for less, on mid and high. The two do not replace each other: the rim is for near, this number for far.

**A correction to that note:** its model did not contain the 25%. For its near views that matters little (average level 0.1 at 900 units, 0.5 at 2,000).

Tools: `~/opentes3-work/gfx346/tool/coverage.mjs`, `fit.mjs`; `~/opentes3-work/gfx346/leaf/cov.cpp`, `sheet.jpg` (from game files, never commit).
