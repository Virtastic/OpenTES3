# What players look at most and nobody had looked at together (pass 324)

OT3-1065, notes only, 2026-12-22, code at `c9a8cdb58`. Eleven things, one verdict each. Older notes hold the details and are linked; this
page says what is true today, what is best next, and what is not worth doing.

**How sure.** *Measured*: counted in the live log (216 h, hotfix 13) or on a bench. *Computed*: worked out from the retail files or the game's own
numbers. *Read*: from the code. *Estimated*: neither. No new frame was taken in this pass.

## The verdicts

| # | thing | today | best next step | cost | P |
|---|---|---|---|---|---|
| 1 | Fire and smoke | flames keep their colour with OT3-1188 (in this release); **chimney smoke shines at midnight** (live) | **in code, on**, `?plume=0` | 0 ms, 0 shaders | **P1** |
| 2 | Inventory doll | all of it is drawn on WebGPU from this release on; **edges are stairs** | **drafted**: `doll-supersample.diff` | 0 a frame, 0 MB | **P2** |
| 3 | Invisibility, chameleon, ghosts | right strength; you see the far arm through the chest, and coloured gear turns white | keep the colours, then draw one clean shell | under 0.1 ms | P2 |
| 4 | God rays indoors | none any more (OT3-2146), rightly | **withdraw the approved draft (row 47)**; shafts as part of the window models later | 1-2 weeks | P3 |
| 5 | Text and icons | sharp at 1080p and 1440p; soft on 4K | HU1, to be rebased | under 0.1 ms | P2 |
| 6 | Faces and hair | faces good since OT3-1736; hair edges hard | SMAA on high (code done 2026-12-22, OT3-2069; pictures to come) | 0.3 ms est. | P2 |
| 7 | Enchantment glow | right in the dark since OT3-1170; too weak for the bloom | one shared set of glow pictures, then a small gain on high | 0 | P3 |
| 8 | Spell effects | every shader is there; many pieces per effect | measure first | - | P3 |
| 9 | Blood | on the body, and friends' blows bleed (OT3-1202, 1220) | spray away from the blow (BL2) | 0 | P3 |
| 10 | Hands and weapon in first person | walls no longer cut the blade (OT3-1185, live) | nothing cheap is left | - | - |
| 11 | Fog of war on the map | good | **nothing**: a finer one looks the same | - | - |

## 1. Smoke that shines at night (P1, landed 2026-12-22, not baked)

**What we have.** Four models: `chimney_smoke02`, `chimney_smoke_small`, `chimney_smoke_green`, `x/ex_volcano_steam`. Their puffs are born nearly black, and
the original hides that with light of the smoke's own: 0.76, 0.89, 0.95 and 0.65 (computed, read from the four files). That light is added after the sun's, so it stays when the
sun goes. OT3-1188 (in this release, not live yet) caps particles at white, which does not help here: the smoke sits just under the cap at every hour.

**What is wrong.** Smoke has no time of day. Mean over a puff's life and over all directions, `chimney_smoke02`, computed from the game's weather table ("today" with OT3-1188's cap):

| | today (red, green, blue) | with the draft | brightness |
|---|---|---|---|
| clear, day | 0.98, 0.98, 0.98 | 0.84, 0.84, 0.88 | 0.86 of today |
| clear, sunset | 0.96, 0.95, 0.95 | 0.67, 0.49, 0.51 | 0.57 |
| **clear, night** | **0.88, 0.90, 0.93** | **0.23, 0.30, 0.47** | **0.33** |
| ashstorm, day | 0.96, 0.93, 0.92 | 0.66, 0.43, 0.36 | 0.52 |
| rain, night | 0.91, 0.92, 0.94 | 0.28, 0.32, 0.43 | 0.35 |

This fits the picture of release 2c, where Seyda Neen's smoke at night was six times as bright as the wall beside it
([`archive/smoke-steam-plumes-lit-wind-distance.md`](archive/smoke-steam-plumes-lit-wind-distance.md), finding SM1, P1 since 1 December and never built).

**What landed** (OT3-1296, decided yes 2026-12-22; `NifOsg::lightPlume`, `[Shaders] web plume light`, `?plume=0`). When one of the four models appears
outdoors, its own light moves into the colour of its puffs, so the smoke is pale and takes the light of the hour. No shader changed: no new pipeline on
WebGPU, and the shader bake stays the same. Two things differ from the draft:

- **The draft went half dark in broad daylight.** Every particle system has one normal, (1, 1, 1), turned with its object. For all 15 chimneys
  of `chimney_smoke02` the sun is behind it from about 16:00 to nightfall; the table above is a mean over all directions and hides
  that. The smoke now faces up, however its house was turned, so it has the light of open ground at every hour, also under row 65's
  moon, which stands in the north. Its colour is at most 0.8, or it would look like chalk at night.
- **Indoors nothing changes.** 23 steams of the volcano model stand in caves, tombs and Sotha Sil, some over lava, and six smokes in Velas Manor. The
  change is made on the object that appears, not on the model, so these keep their own light. Mournhold's open streets follow the hour.

`chimney_smoke02`, clear sky, not turned; computed from the same table, mean over a puff's life:

| hour | before | the draft | landed |
|---|---|---|---|
| 12:00 | 0.99, 0.99, 0.99 | 0.99, 0.99, 1.00 | 1.00, 1.00, 1.00 |
| 16:00 | 0.98, 0.98, 0.99 | 0.53, 0.54, 0.62 | 1.00, 1.00, 1.00 |
| 18:00 | 0.97, 0.98, 0.98 | 0.41, 0.42, 0.50 | 0.62, 0.55, 0.59 |
| 19:00 | 0.93, 0.94, 0.97 | 0.28, 0.31, 0.39 | 0.35, 0.31, 0.36 |
| 0:00 | 0.88, 0.91, 0.96 | 0.19, 0.24, 0.36 | 0.28, 0.40, 0.65 |

At midnight that is 0.43 of today without row 65, and 0.39 to 0.40 with it, whatever Masser's phase and place. In rain at noon it is 0.72 of today,
in an ash storm 0.55 and brown like the air. At 9:00 it is 0.80.

**What keeps its own light** (every particle system of the retail archives was read, 678): fires, candles, sparks, spells, ghosts, weather; the steam over lava
(`terrain_lava_vent*`, `steam_lavariver`); the blue-green steam of the Sixth House; the steam of Sotha Sil; the red cloud over Red Mountain
(`active_blight_large`: blight, not smoke). The steam in the Chamber of Song (`act_bm_pipe_parts00`) has no light of its own to begin with, stands indoors and is not on the list. 66 of the 194 fumaroles outdoors stand within 1,000 units of lava or a lava vent; they follow the hour too, and the lava does not light them.

**Checked:** `plumelight.test.ts`, the page and s2009 plan tests, the syntax gate, and `lightPlume` run natively on a small scene of real OSG nodes. **Not seen in the game**; the pictures are `plume-midnight`, `-sunset`, `-noon` and `-steam` of s2009.

**Rest of SM1-SM7:** smoke that leans with the wind (SM3) and widens as it rises (SM4) are the next two, P2, a day each. **Fire:** the heart of a flame could be brighter than white on high now that HDR is on (FL4, P3).

**Cost** computed, not measured: 0 shaders, 0 draws, 0 passes; one addition a puff and frame, one small state copy when a chimney appears. The same on low. **Risk** low. **Multiplayer** none. **Needs** an engine rebake; no assets, no licence.

## 2. The doll in the inventory window (P2, drafted)

**What we have.** `characterpreview.cpp` draws the figure into a picture of 512 x 1024 only when something changes. On WebGPU of 30 November it was missing
from the window altogether (picture of s1011, build `b7c678608`; WebGL2 drew it). Two causes are fixed and **not live yet**: missing shaders (OT3-1834) and a
picture taken before its shaders were ready (OT3-2084). s2001 is written to prove it and has not run.

**What is wrong.** The edges of hair, armour and weapons are hard stairs: the scene has no multisampling, and the pass that smooths the world never sees this picture.

**The draft** (`doll-supersample.diff`, OT3-1519) draws the figure at up to twice its size and lets the interface shrink it, so each pixel is the mean of four. **It needs no memory**, because twice the size still fits the picture we have:

| screen | the doll's box | drawn at |
|---|---|---|
| 1366 x 768 | 70 x 141 | 140 x 282 |
| 1920 x 1080 | 128 x 255 | 256 x 510 |
| 2560 x 1440 | 196 x 392 | 392 x 784 |
| MacBook Air | 182 x 363 | 364 x 726 |

(computed for the default window). A larger window takes what fits, the same share of both sides; until now each side was cut off by itself, which could stretch the figure.
**Checked:** `dollsamples.test.ts` 2 of 2 (it compiles the real header), compile check 6 of 6. **Not seen in the game.** The figure in the race menu is already drawn at 2.1 times its size on an ordinary screen, but only about 1.1 times on a
high-density one; the same step there costs 3 MB (P3).

**Cost** one drawing of one person per change of clothes, four times as many pixels. **Risk** low; a click on the doll uses the same size, and the test checks that. **Needs** an engine rebake.

## 3. See-through people (P2)

Read, unchanged since [`actors-translucency-invisibility-chameleon-ghosts.md`](actors-translucency-invisibility-chameleon-ghosts.md): invisible is 25% for you and 5% for anyone else, Chameleon 25-75%. This matters more here
than in the original, because a friend at another stage of a quest and a fight you are not part of are drawn as ghosts.

- **Coloured robes and armour turn white-lit** when a person fades (`TransparencyUpdater` replaces the material). TR1: multiply the strength only. Half a day, shaders and rebake.
- **You see the inside of the chest and the far arm.** TR2: first the depth of the whole body, then its colour. A day or two, under 0.1 ms for the usual 0-4 such people (estimated).

Since OT3-2250 WebGPU keeps see-through draws from frame to frame; TR2 must not undo that. **Both are built for ghosts (OT3-2475, not yet seen on a screen); chameleoned and invisible people still have both faults.**

## 4. God rays indoors (P3, and one approved draft to withdraw)

OT3-2146 (`7daac4821`) found that the pass looked for bright window panes and that **retail panes are dark**: the brightest averages 0.50, and the pass asked for 0.85. What it streaked were flames and lit walls. Rooms have
none now; Mournhold's open-air places keep them.

**The approved draft for the mid tier (row 47, `hf16-47-shafts-mid.diff`) works the same way, with an even higher limit of 0.9.** So it would streak
flames too and never a window. It should not be built; [`DECISIONS-PENDING.md`](DECISIONS-PENDING.md) says so now.

What would work: a soft beam as geometry behind the window models that let daylight in, by day, bent to the sun's height. It needs a list of windows with their
directions (by hand or from the models), one more shader, and rooms that know which side faces out. 1-2 weeks, 0.1-0.3 ms (estimated). Only after the lamps' own light has been seen.

## 5. Text and icons at 1080p and 1440p

**At 1920 x 1080 and 2560 x 1440 nothing is blurred** (read): the page draws one pixel per screen pixel up to 4 million (1440p is 3.7), on every tier, and text and icons are laid out one to one. Letters are
16 pixels high, as large as a web page's; 1,277 of the 1,427 retail icons are 32 x 32 and shown at that size.

- **4K is soft:** 8.3 million pixels are cut to 4 and stretched, 0.69 of native, letters included. HU1 ([`ui-hidpi-gui-scale-text-icons.md`](ui-hidpi-gui-scale-text-icons.md)) keeps the letters native and
  lowers only the world. Draft `rank7-hidpi-hu1-r2.diff`, row 6; **it no longer applies in 6 places.** A day with the rebase.
- **Nobody knows how many players this concerns:** no telemetry line carries the size of the picture (checked in the live log). One field, `px=WxH dpr=`, in the 5 s line would tell, and it would give every GPU time its meaning. Page only, an hour, **P2**.
- **The interface has no size setting.** The browser's zoom (Ctrl and +) enlarges it, since the page divides by the window's size (read, not tried); the letters stay soft until the page is loaded again. No button is proposed: the HUD stays vanilla.

## 6. Faces and hair

Faces are the sharpest thing in the game: at talking distance their texture is stretched 1.3 times, a wall's 2 to 10. Skin has its soft shading on all tiers
(OT3-1736, not live yet), and the hard line across a face turned from a lamp is gone (OT3-1178). What is left are **hair edges**: strands are cut
out of a texture, one sample a pixel. SMAA on high (row 43, approved) helps most; done 2026-12-22 as a new shader (OT3-2069), not yet seen in the game. Next, P3: the
highlight along the strands (K2) and a glint in the eye (K3), [`archive/skin-hair-eyes-heads.md`](archive/skin-hair-eyes-heads.md). Better head models stay bring-your-own.

## 7. Enchantment glow

Since OT3-1170 the shimmer is light of its own and shows in dark tombs. Two small things, P3:

- **Every enchanted item makes its own 32 pictures** (read, `sceneutil/util.cpp` `addEnchantedGlow`: `new osg::Texture2D` for each frame of the shimmer), though all items show the same 32. They are tiny, but a party in enchanted
  gear makes hundreds, and each is handed to the graphics card when first shown. One shared set: 2 hours, engine rebake, no change to the look. How much it saves was not measured.
- On high the shimmer never reaches the bloom, because it adds 2 to 14% of its colour. A gain of 1.5 on high (OT3-1184) is a question of taste.

## 8. Spell effects

- **First cast.** Of 397 live reads that stopped the game for more than 0.3 s, **none was for an effect during play** (measured; the page names at most 30 a page). Four were for the piece with `vfx_hand.dds`, all four before the world appeared. So no draft from this pass.
  That does not mean a cast never stopped the game: shorter stops are not named in the log. Finding 929 found the path in the code, and `2b26fc11b` now fetches effects and summoned creatures in idle time (in code, not baked; s2028 not run).
- **Shaders.** Frost and Lightning Shield, Alteration and Mysticism areas are in the bake (OT3-1800). s1716 casts them and has never run: this afternoon's batch stopped before it.
- **Drawing.** `cure_hit` is 44 pieces, `lightning_area` 26, `lightningbolts` 18. In a fight of ten casters that may be hundreds of draws; nobody has counted. s1811's worst frame after a teleport had 2,013 draws without any spell. Count first
  (E1 in [`archive/effects-spell-vfx.md`](archive/effects-spell-vfx.md)), then the distance cut (E2, OT3-1149).

## 9. Blood

BL1 and BL3 are live since hotfix 13. The spray still goes along a fixed direction of the world instead of away from the blow (BL2, OT3-1210): half a day, no frame cost, P3. Drops on the ground are
drafted and off (`look-OT3-1233.diff`), a question for the maintainer since pass 170.

## 10. Hands and weapon in first person

OT3-1185 is live: a wall no longer cuts the blade. Hand textures are 128 x 128 (93 of 101) and fill a large part of the screen, so they are probably the most stretched texture in view, 5 to 8 times
(estimated). The grain of [`textures-sharper-up-close.md`](textures-sharper-up-close.md) leaves skin out on purpose, and a better filter was measured as not worth its reads. The player still casts no shadow in first
person (OT3-1211, as on desktop, P3).

## 11. Fog of war

The map keeps 32 x 32 values for each cell and blends between them. Worked out offline with the game's own formula at 512 pixels a cell, 32 and 64 values look the same: the edge is
a wide soft ramp, not blocks. **Nothing to do.** What does look rough is the coast of the **world** map: squares of 2 x 2 and a stair-stepped shore (WM1 in
[`ui-world-map-blocky-coast.md`](ui-world-map-blocky-coast.md), P3, half a day).

## Order

1. `plume-light.diff` (landed 2026-12-22) and `doll-supersample.diff`: ready, small, seen by everyone. One picture pair each.
2. The size of the picture in the telemetry line.
3. TR1, then TR2: friends are ghosts more often here than in any other Morrowind.
4. HU1 and SMAA, rebased.
5. Then smoke in the wind, the world map's coast, one set of glow pictures.
