# Leaves: why whole cards were black, and a cheap way to soft edges (pass 343)

OT3-1065, notes only, 2026-12-23. Tickets: OT3-1542 (black cards, mended), OT3-1126 (hard edges, open), OT3-1219 (light through leaves).

**In short:** whole leaf cards of trees and bushes were drawn almost black by day. **That is mended in the release build and still there in the live one.** The hard edge of leaves is not mended. There may be a cheap way: draw the leaves cut out as today, then once more, blended, only where the first pass left the soft rim. Modelled, it takes away more than half of the difference from the original's soft leaves. Not built.

## 1. The black cards

- **Seen** in seven pictures of build `e737b718` (WebGPU, high; `~/opentes3-work/logs/rc-e737b718/looks-ask-outdoor/`), clearest in `wind-high-wind-isles-clear-before.png` and `grasstint-high-grass-isles-hill-before.png`. Tree crowns and comberry bushes: one card green, the next black, at noon. The wind has nothing to do with it; the "before" pictures have it too.
- **Measured:** the black cards of the bush are about (6 to 12, 7 to 14, 6 to 13) of 255, lit cards beside them (77, 87, 75), the shaded ground (33, 33, 30).
- **Cause:** OT3-1542. A plain white material was lost on loading, and the shader took a fifth of the ambient light instead of all of it. A leaf turned from the sun has only ambient light, so it went black.
- **How sure:** I drew the same view outside the game, from the game's own files, with sun, ambient light and shadow (no haze, no occlusion, no filmic curve). Share of leaf pixels darker than 25:

| view | with the fault | mended | mended, and light through leaves (OT3-1219) |
|---|---|---|---|
| Ascadian Isles, noon | 81% | 10% | 8% |
| Bitter Coast, noon | 62% | 3% | 2% |
| Bitter Coast, low sun behind the tree | 79% | 30% | 29% |

- **In the game with the mend:** no black card in the crowns of s2145 (`fa9f1157`) or in the outside pictures of s1481 (`1152f3dc`, WebGPU, small). Both are other places than the ones above; **nobody has taken the same view again.**
- **Builds:** the mend `02a30a9cb` is in `fa9f1157` and `60271e3a8`, not in `e737b718` and **not in the live `8093645c`** (git).
- **What follows:** every picture of plants, people or clothes from `e737b718` or older is too dark in the shade. Do not judge a look for leaves by it. The pair for wind is still good for motion.

**Light through leaves (OT3-1219) drops in rank.** With the mend it brightens the median leaf at noon from 43 to 47 (Isles) and 54 to 59 (Bitter Coast), and does nothing one could see against a low sun. The archived note promised more because it was written with the fault in the picture.

## 2. The hard edges

**What we have.** `openmw/files/data/meshfixes/meshfixes.yaml` turns blended plants into cut-out ones, so that their cards can be merged: 5 or 6 draws a Bitter Coast tree instead of 53 to 60. The price is an edge like a punched sheet, on every tier (seen, s2145 `high-crowns` beside `retail-crowns`).

**The idea.** Keep the merged, cut-out draw. Then draw the same merged leaves a second time, blended, writing no depth, and only where they lie in front of what is there. Where the first pass drew a leaf, the depth test refuses the second. What is left is the rim that was cut away.

- **Modelled** at 1920x993, noon, against leaves blended in the right order (root of the mean squared difference in brightness, over all pixels with leaves):

| view | cut out, as today | cut out, then the rim | rim, share of the picture |
|---|---|---|---|
| Bitter Coast (cut at 160) | 22.1 | **9.3** | 6.6% |
| Ascadian Isles (cut at 128) | 13.4 | **9.5** | 4.5% |

- **Why sorting does not matter:** where there is a rim, it is 1.1 layers deep on average. That is why the merged draw can stay merged.
- **By eye**, in the model: twigs taper and the sky shows through them, close to the original.

**Cost.**

| | low | mid and high |
|---|---|---|
| draws (main thread) | at most as many again as the leaves have today: 5 or 6 a tree. Within 2,048 units stand 2 to 7 trees (counted at five places), so 10 to 42 | the same |
| graphics card | the leaf cards cover 0.5 of a screen in the Bitter Coast view, tested once more; 6.6% of the screen is lit and blended. **Not timed** | the same |
| memory, download | 0 | 0 |

**On low: no.** Low is held back by the main thread. **On mid and high:** only near the player (2,048 units), where the edge can be seen.

**Risks.**
- The second draw must put its vertices exactly where the first did, wind included, or the rim flickers.
- Fog, occlusion and haze read the depth, and the rim has none. The haze would be worked out for what lies behind the leaf. That is so for every blended thing today.
- WebGPU: a blended, alpha-tested material class exists in the shader bake (`alpha-blended+tested`, `wasm-build/webgpu/permutations.mjs`). Whether it covers every plant is not checked.

**Needs:** engine rebake; perhaps a shader bake. No assets, no licence question. Multiplayer: nothing.

**Corrected in pass 346:** this model left out that the engine raises alpha by 25% for each mip level. Near the player that changes little; far away leaves stand too thick, see [`leaves-far-away-too-thick.md`](leaves-far-away-too-thick.md).

**Order:** not for Christmas. Best in **rebuild 2**, which draws solid things anew: the second pass can use the first one's list. Prove it with one tree and one picture pair before anything else (view `bctree-near` of `wasm-build/look-ab.mjs`). **Priority P2.**
