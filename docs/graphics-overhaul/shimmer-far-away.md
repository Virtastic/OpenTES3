# Flicker far away: leaves, hanging moss, ropes (pass 348)

OT3-1065, notes only, 2026-12-23. Ticket: OT3-3219. The question: what can be done on low and mid without another pass over the picture? The tone of distant crowns is in [`leaves-far-away-too-thick.md`](leaves-far-away-too-thick.md), the edge close by in [`leaves-black-cards-and-soft-rim.md`](leaves-black-cards-and-soft-rim.md).

**In short: not much for nothing.** The edge smoothing we have already takes a third of the flicker away. One number in it takes another 13%. The only thing that does clearly more is the soft rim for leaves (OT3-1126), which draws the leaves a second time. Nothing here is for Christmas.

**All numbers are modelled**, nothing was seen in the game: real trees from the game's files, drawn outside the game at 1280x720, the picture moved by an eighth of a pixel a frame. "Flicker" is how much a pixel's brightness (0 to 255) changes from frame to frame beyond what it should, against a picture with 36 samples a pixel and blended leaves.

## Why it flickers

A leaf pixel is either there or not (`alphaTest`), and the scene has one sample a pixel. A twig, a moss string or a rope thinner than a pixel is therefore a row of dots, and the dots change place with every step one takes. The textures themselves are calm: mip levels are blended and filtered 16 times along the slope, on every tier. The original of 2002 blends its leaves, so theirs are calmer; its ropes have the same steps.

## What helps leaves

| | Bitter Coast, 2,000 to 8,000 units | Ascadian Isles, the same | Bitter Coast, close (300 to 2,000) | cost |
|---|---|---|---|---|
| no edge smoothing (`?postaa=0`) | 17.8 | 15.8 | 16.4 | - |
| **today, low and mid** | **11.8** | **10.6** | **10.9** | - |
| softening 0.75 instead of 0.5 | 10.2 | 9.2 | 9.4 | 0 |
| leaf factor 0.1 (OT3-3153) | 12.7 | 10.9 | 11.2 | 0 |
| both | not run | 9.5 | not run | 0 |
| soft rim | 8.7 | 8.6 | 5.6 | leaves drawn twice |
| soft rim and leaf factor 0.1 | 8.2 | 8.2 | not run | the same |

- **OT3-3153 alone makes the flicker a little worse** (3 to 7%), because thinner crowns have more holes. It is still right for the tone, but it ships only with the softening (decided 25 December; both on `ot3-jan-next`). Together with the softening the sum is better than today in the Isles.
- **A coarser mip level for leaves** (one level) gives 9% together with the factor 0.1, but blurs leaves close by. Not proposed.
- **In a still picture** I can hardly tell 0.5 from 0.75. This can only be judged in a film.

## What helps ropes, masts and fence posts

Dark sloping lines against the sky:

| width in pixels | no smoothing | today | softening 0.75 | softening 1 |
|---|---|---|---|---|
| 0.25 | 23.7 | 15.2 | 11.6 | 8.9 |
| 0.5 | 20.3 | 12.4 | 9.8 | 8.5 |
| 1 | 19.4 | 12.8 | 11.8 | 11.5 |
| 1.5 | 17.9 | 5.8 | **6.8** | **7.9** |
| 2.5 | 15.9 | 4.5 | 4.6 | 4.6 |

**So more is not simply better.** Lines of 1.5 pixels get worse, and all thin lines get paler. That is why the proposal stops at 0.75. Nothing else without a pass helps a rope: it is a solid body, no texture.

## Ranked

| # | what | tiers | cost | needs | priority |
|---|---|---|---|---|---|
| 1 | Soft rim for leaves (OT3-1126): calmer by 19 to 26% far away and by half close by, and it mends the hard edge too | mid, high | the leaves once more; to be measured first | engine, shader bake | P2, after Christmas |
| 2 | `EA_SUBPIX` 0.75 (OT3-3219) | low, mid | 0 | engine, shader bake, with OT3-3153 | P3, a look call from a film |

**Risk of 2:** fine contrasts in textures close by get softer where neighbours differ by more than an eighth of the brightness. Not measured on walls or faces. Multiplayer and licences: nothing.

**Not proposed:** several samples a pixel (memory and bandwidth on every pixel, and WebGL2 cannot do it with our effects); smoothing over several frames (needs the movement of every pixel, which we do not have).

**High** uses SMAA with a softening of its own (0.4). I did not model it. The pictures of step `smaa` show ropes and leaves standing still, so they cannot answer this question either.

Tools: `~/opentes3-work/tmp-p348/shim/shim2.cpp` and its `.txt` results (pictures there are from game files, never commit).
