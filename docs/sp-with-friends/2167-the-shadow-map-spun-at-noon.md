# 2167: round noon, and with Masser high, shadow edges near the player still step once or twice a second

- **Where:** engine, `MWShadowTechnique::computeShadowCameraSettings` (web build only), mirror in `wasm-build/webgpu/wg_shadows.hpp`.
  **Ticket:** OT3-3283 (OT3-1065). **Status:** mended on `ot3-january`, 24 December 2026, not played yet. Needs an engine image.
- **What:** what 2162 leaves over. The shadow map's side axis is taken from the light and "up". The sun passes high overhead from east to west, so
  round noon its bearing swings from one side to the other, and the map turns with it, about five times as fast as the light itself moves. Masser does
  the same near its highest point. The pattern of texels turns about the player, so a few metres off each edge goes from texel to texel.
- **How much:** 300 units from the player, texel 1 unit, time scale 30: up to 1.9 texels a second under the sun, and as much under Masser. **Who:** everybody out
  of doors with shadows on, both renderers, from about 11 to 15 o'clock. The live build has it, hidden behind the far stronger 2162. **Severity:** low.
  Counted in host tests, not seen in a running game.
- **The mend that is held:** the axis from north, which lies beside the path of the sun and of Masser: at most 0.74 texel a second under the sun and 0.55 under
  Masser. Drawn by a program with s2226's pose, mask and limits (32 pictures), the share of the ground that shivers at 12:54 goes from 1.4 to 1.9 % to 0.000 %, at 14:00
  from 1.2 to 2.2 % to at most 0.034 %.
- **Why it is held:** each cascade is a square whose side is a power of two. With the axis from up, the picture's width lies along one side of the square. With the axis from
  north it lies askew when the light is low, needs a larger square, and in some window shapes that is the next power of two: texels twice as large, shadows
  half as fine. Counted over 29 hours of light (the sun from 6 to 20, Masser from rise to set), looking up and down by 10, 25 and 50 degrees:

  | window, width to height | low and high | mid |
  |---|---|---|
  | 1.30 to 1.40, 1.75 to 2.05, 2.35 to 2.45 (16:9 is 1.78) | the same at every hour | the same |
  | 1.45 to 1.70 (16:10 is 1.60) | twice as large in up to 10 of the 29 | the same |
  | 2.10 to 2.30 | the same | twice as large in up to 14 of the 29 |

- **What holds:** the axis from north never lies along the light (0.99 is where the other axis is taken; sun 0.26, or 0.60 with "match sunlight to sun" off, Masser 0.82, rooms 0.53,
  a night without a moon 0.00), so it never flips. Both renderers use this one function. The test of the mirror is red when only one file is changed. The syntax gate is ok in all six modes.
- **How it was finished (24 December):** the axis is square to the path of the light that shines: north for the sun, and for Masser, whose path lies 35 degrees off north,
  his own (`MWShadowTechnique::setBesideLight`). Counted over 24 window shapes, the five cascades and 29 hours of light, his texels are larger than with the axis from up in 16 of
  1,680 cases instead of 84 with north, and his pattern runs 0.37 texel a second instead of 0.55. For the sun it stays 46 of 1,800 (3 in 100), at hours when it stands low: shadows half as
  fine there, against edges that no longer step round noon in any window. Taken: a step is seen in motion by everybody, the coarser edge by few.
