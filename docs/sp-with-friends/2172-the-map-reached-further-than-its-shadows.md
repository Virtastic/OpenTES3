# 2172: people and small things some 15 to 28 metres ahead cast no shadow

- **Where:** engine, `MWShadowTechnique::cropShadowCameraToMainFrustum` (web build only), `openmw/files/shaders/compatibility/shadows_fragment.glsl`.
  **Ticket:** OT3-3499 (with OT3-3353). **Live:** the same code.
- **What the player sees:** on high, somebody who walks away has a shadow up to about 15 m, none from there to about 28 m, and one again beyond. On medium the gap is about 11 to 16 m. Barrels, posts and
  small trees likewise. Houses keep theirs. **When:** looking north or south for most of the day, east or west round noon. Looking askew it is there too, but farther off (30 to 44 m) and partly faded. **Who:** medium and high, both renderers. Low has one map and is right.
- **How sure:** read in the code and worked out. A second reader reckoned it again by another way (2026-12-24) and got the same: high 15 to 28 m, medium 11 to 16 m, live too. Nobody has seen it: the pictures at hand show people within that distance only in directions where it does not happen. **Severity:** medium.
- **Root cause:** there are two shadow maps, a fine one for the first quarter of the distance and a coarse one behind it. In the original engine each map is exactly as large as its part of the view. The web build
  rounds its size up to a power of two, so that the pattern holds still when one turns. The shader takes a point from the fine map wherever that map reaches; but only what stands in the map's own part of the
  view is drawn into it. Between the two edges the map is empty: no shadow. At the sides of the screen it is the other way round on medium: the mix with the coarse map begins before the fine one's part ends, and the coarse map has no casters there.
- **Mend, off, `?snugshadow=1`** (`[Shadows] web snug fit`, `webshadowfit.hpp` `snugCrop`): each map is only as large as its part of the view can ever need, in steps of an eighth of an octave, and gets the
  casters of everything that is read from it. The size depends on the lens and the distances, not on where one looks, so the pattern still holds still. The same maps then show finer shadows, as far as before, **near by and far off, not in between** (16:9, units a texel, worked out):

  | | near, was | near, now | far, was | far, now |
  |---|---|---|---|---|
  | high with built-in graphics | 2 | **1.25** | 8 | **5** |
  | high | 1 | 0.63 | 4 | 2.5 |
  | medium | 1 | 0.94 | 4 | 3.75 |
  | low (one map) | 1 | 0.63 | | |

  **Coarser in a belt.** The near map ends sooner now: up to about 20 m ahead and 13 m to the side it stands alone, and from there to where it was read before (28 to 34 m)
  shadows come from the far map: 5 units a texel instead of 2 with built-in graphics, 2.5 instead of 1 on high, and with one tap instead of four. On medium the belt is thin (0.94 against 1 unit). Low has one map and no belt.
- **The size must not stick (review, 2026-12-24):** the first map ends at a quarter of the distance or, with nothing nearer in view, at the nearest thing: looking up at a far hill, or levitating. The map's size only
  ever grows, so one such look left it at about 3.5 units a texel for the session. Now such a frame gets the size it needs and keeps nothing; while it lasts the shadows, all of them far off, may change their grain. The code without the
  switch, live too, had the same fault and a worse one after a room: mended by OT3-3500, finding 2173.
  To see it in a test build: `__omwShadowStats.texel0` and `.split` before, during and after a look up at a far hill.
- **Not proven:** a third shadow map. Nobody gets one (`?shadowmaps=3` only); where its casters begin has not been worked out.
- **Costs, not measured:** the fine map draws the casters of about twice the ground (the shadows that were missing), the coarse one a few more. The host test prints both ratios.
- **What could go wrong:** thin shadows look thinner; the four-tap softness near by is as many texels as before and so narrower; a line where the fine map ends, 8 to 20 m ahead.
- **Proof:** `server/test/shadowfit.test.ts` with `wasm-build/shadowfit-hosttest` (three tiers, four window shapes, four lights, 96 looks: no shadow missing, sizes as in the table, grid at rest; the old crop fails it; four looks with nothing near, after which the size is the old one again). **Not run yet, not seen.**
- **To look at:** `s2005` step `laptopsnug` (five views of Balmora on a laptop's settings, both ways, with times and draws; `balmora-over` and `balmora-turned` show the foot of a house some 17 to 28 m off, standing and turned: the belt), and on high near noon a person 1,300 units due north on a level street, `?snugshadow=0|1`.
- **Needs:** engine and page; the name is on the server's switch list too. No shader changes.
