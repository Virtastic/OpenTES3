# Low and small laptops against the original, and what is wrong in weather, night and water (pass 337)

OT3-1065, notes only, 2026-12-23. Continues the low section of [`differs-from-the-original.md`](differs-from-the-original.md).

**What was looked at.** Pictures of build `fa9f1157` (22 December): Seyda Neen and Balmora at noon and one room, on low, mid and high, beside a column in which our own engine imitates the original (s2145; it is not the original program). Night and rooms (`rc-fa9f1157/looks-light`).
Storm, ash and fog on high, from the older build `e737b718`. **No picture exists of low in Vivec, at night or in rain, of an integrated graphics card, or of any magic.** What is said about those is *read*. The run on `1152f3dc` had no pictures yet at 03:02 UTC.

*Seen*: in a picture. *Measured*: average colour of a patch, 0 to 255. *Counted*: from the retail files. *Read*: in the code.

## 1. Low, from the first minute, by how many people see it

| # | what looks wrong | where | cause | how sure | state |
|---|---|---|---|---|---|
| 1 | **A white wall instead of distance.** Everything is perfectly clear up to 6,144 units and gone at 8,192. In Seyda Neen one tree is half crisp and half a white ghost, and the hill behind the hut goes from dark rock to white within a short stretch | every view outdoors in fair weather. Expected in Vivec too; no picture | the page starts the fog at 0.75 of its end on every tier (`webfog.hpp`). Mid and high have haze under it, low has none | seen, measured | **draft, OT3-2742** (below) |
| 2 | **People appear at 43 m** | towns, Balmora most | `actors` 3,072 | counted (pass 333) | rebuild 3 |
| 3 | **Sunlit ground, planks and moss 1.5 to 1.8 times as bright as the original's** (table below) | outdoors by day, **every tier** | noon light falls from the true height of the sun (`match sunlight to sun`), and sun plus ambient may exceed full light (`clamp lighting = false`) | measured; cause read | on purpose. `?suncap=1` (OT3-2456) and `?daycolour=1` (OT3-2529) wait for a yes |
| 4 | **Leaves with hard stairs** (corrected in pass 342: roofs and ropes are smooth on low too, and the leaves are the same on mid and high) | trees, everywhere | leaves are cut out instead of blended, on every tier | seen | OT3-1126; nothing cheap enough |
| 5 | **Flat blue water with a hard line at the shore** | Seyda Neen, Vivec | no shore tint, foam or caustics on low | seen | `?shore=1`, 0.4 ms (computed) |
| 6 | **Nights lit from the wrong side**: a wall glows blue-white without a moon, and light runs through houses | every night outdoors | the original's night sun stands where no moon is; moonlight is off on low | seen on another tier with the switch off; low read | `?moonlight=1`, cost 0 or less. Needs one picture on low, then a yes |

**The room** (Arrille's): the same mood as the original with somewhat brighter corners. No fault found (seen).

**Integrated graphics that stay on high** (read, no picture): they keep the haze, so row 1 does not touch them. They get 12,288 units of view, smaller shadows, and none of the relief, sunbeams, soft corners or bloom.

| patch | original (imitated) | ours |
|---|---|---|
| ground, Balmora | 52, 45, 26 | 84, 76, 47 |
| pier planks | 49, 49, 42 | 88, 87, 77 |
| house wall | 85 | 84 |
| far roofs, Balmora | 166, 180, 197 | low 74, 69, 58; mid 99, 101, 99 |
| hill left of the hut | 92, 99, 107 | low 45, 43, 39; mid 78, 80, 83 |

The last two rows are row 1 in numbers: in the original the distance is pale and blue, on low it keeps its dark colours until the wall.

## 2. Weather, night, water, magic

| # | what | tiers | cause | how sure | state |
|---|---|---|---|---|---|
| 1 | **Things under water are fogged twice** | every tier, in mist and ash, and far out in fair weather | the picture of the bottom has the fog in it, and the surface puts its own on top. OpenMW switches the first one off with an `osg::Fog`, which does nothing on the web | read. Two pictures fit it (pale shapes in the sea, `seastate-high-sea-fog-before`, `-ashwind-before`) **but do not prove it**: under a clear sky such a shape is bright too | **draft, OT3-1541** (below) |
| 2 | **See-through things count as solid for soft corners, contact shadows and sunbeams** | mid and high with a real graphics card | those effects read the depth of the whole scene, and see-through meshes write into it | counted: 2,355 such shapes; 9,214 placed things not yet on our repair list (ice, Dwemer lamps, rug fringes, lava, Vivec's waterfalls, lanterns, webs). The effect itself is seen in one place only: faint upright streaks on the sky beside hanging moss, on mid and high and not on low, visible only with the contrast raised. That they come from this is assumed | open, after the release. The rain had the same fault and is mended (OT3-2473) |
| 3 | Rain in dark steps, white dots on wet rock, stripes on the ground, a wet sea floor | - | - | seen in the older build | mended since: OT3-2473, 2474, 2466, 2556 |

**Magic:** no picture exists, so nothing is claimed here beyond the losses online in [`differs-from-the-original.md`](differs-from-the-original.md).

### WebGPU against WebGL2: missing shaders

**No `wgsl miss` and no `wgsl fallback` line** in any log of `rc-fa9f1157`, nor in the few of `rc-1152f3dc` up to 03:02 UTC. So there is no object to name yet. The later logs must be searched when that run ends.
The lines "uniform not found" are harmless: the ground takes its colours from its vertices, and the figure in the inventory has no fog.

**Not covered by that search:** `keycheck.json` lists gaps on purpose (OT3-1844), glows and reliefs nobody meets in play (`webgpu-key-checker.md`). They draw with the nearest shader and write a `wgsl fallback` line when they are met.
Its test was red on the branch because of the new `farPlayers` field: OT3-2743, mended in `ad9997e3d`.

### At the shore, on WebGPU (pass 339)

Looked at: the four sea pictures of `e737b718` (high: clear, fog, storm, ash) and the pier of `fa9f1157` on all tiers. Read: `water.frag`, `waterlook.hpp`.

- **The bright blue sea in fog is the double fog of row 1.** In the picture the deep water is (50, 80, 130), bluer than under a clear sky, in weather whose own
  colour is a pale grey-blue. Computed: the sea floor's picture arrives already white with fog, the water takes the red out of that white, and strong blue is left.
  With 23 m of water and a floor 60% white (both assumed) that gives (4, 47, 83); with the floor fogged once (4, 27, 31). Mirror and the surface's own fog come on top. **Mended in `1b9185b32`** (OT3-1541), not seen.
  No step of today's pictures shows the sea in fog on high. The pair to take: s2009, `OUTDOOR_LOOKS=seastate OUTDOOR_SCENES=sea-fog,sea-ashwind,sea-clear`; read the "after" side against the old pictures.
- **Green shallows in an ash storm are right.** They look odd in a red world, but the water lets green through and takes red. Tinting the water's own colour with
  the storm's light would change it by one or two hundredths (computed): not worth a shader.
- **Rings, waves and the horizon** are in order in the four pictures. The dark bars among the raindrops and the stripes on the rock in them are mended (OT3-2473, 2466).
- **The hull and the banks are missing in the water** on every tier: the mirror holds only the sky. `?mirror=1` is in the code, off, for after Christmas.
- **A lamp's orange light on the ship's stern at noon**, on high and mid only, is no fault. Outdoors a lamp gets only the room the sun leaves (`clamp.glsl`,
  OT3-1269), so it shows where a shadow falls. Low casts no shadow that far, and the imitated original none (read; fits the pictures).

## 3. The drafts

Both in `~/opentes3-work/gfx-diffs-combined/`, tested on `ot3-fan-hf15scen` `84a1ac4e0`, engine rebake, **no shader bake, neither seen in the game**.

**Low's fog starts earlier** (OT3-2742, `ot3-2742-low-fog-starts-earlier.diff`). Low only, **off until a yes**: `?lowfog=1`.

| share of fog at | 3,072 | 4,096 | 6,144 | 8,192 |
|---|---|---|---|---|
| low today | 0 | 0 | 0 | 100% |
| draft | 0 | 17% | 58% | 100% |
| the original, clear weather | 17% | 38% | 79% | 100% |

(Computed.) The start is 0.4 of the end instead of 0.75. Fog, ash, blight and blizzard do not change, so a storm still hides the same on every tier (OT3-917). Snow, rain and thunder are never clearer than fair weather.
Cost: a few additions a frame on the main thread, nothing on the graphics card. **The risk:** 0.5 was once taken back on all tiers because the near scene looked washed out; and when a slow machine halves its view to 4,096 units, the fog starts at 1,638.
Proof: `outdoor-looks` on low, look `lowfog`, five pairs. The Balmora street decides whether near walls stay strong; the pair in thick fog must be alike.

**The bottom of the water is fogged once** (OT3-1541, with OT3-2417, `ot3-1541-water-bottom-one-fog.diff`). Every tier, always on. It also brings the test that reads every number the water cameras and the figure are given (`sidecameras.test.ts`). Cost: none.
**What changes:** in mist and ash, rocks and creatures under water become darker and clearer, as on a desktop. Proof: `sea-fog` and `sea-ashwind` once before and once after; `sea-clear` as the control. Swimming creatures move, so judge the sea floor.

## 4. Next

**Pass 342: [`low-what-is-nearly-free.md`](low-what-is-nearly-free.md)**, what low lacks against mid and the three things it could have for under 1 ms.

1. When the run on `1152f3dc` ends: its pictures, and `grep -E "wgsl (miss|fallback)"` over its logs.
2. Pictures nobody has: low in Vivec, low at 21:00 with and without `?moonlight=1`, low in rain, a cast spell on both renderers.
3. After the release: the 549 meshes of section 2 row 2, starting with waterfalls and lanterns. Counts: `tools-pass337/blended.py`, `placed.py`.
