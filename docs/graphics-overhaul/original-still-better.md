# Where the original still looks better, and what mending it costs (pass 349)

OT3-1065, notes only, 2026-12-23, 15:25 UTC. The four points of [`claims-sheet.md`](claims-sheet.md) section 3. Original textures, no HUD, nothing that costs low its frame rate.

**In short**

- **The cheapest by far is the paler colours (OT3-2529).** The mend is in the build and off. Switching it on is one line of the page: no engine bake, no shader bake, no time per frame. On low it gives the original's strength of colour back in full, on high a quarter to a half of what is missing (two spots, computed). It waits only for the maintainer (row 71 of [`DECISIONS-PENDING.md`](DECISIONS-PENDING.md)).
- **Candle flames cost nothing more:** their mend (OT3-2898) is already in the release build. By calculation they are yellow again. A picture must confirm it.
- **The shadow under the bridge is better than I wrote.** The mend of 22 December (OT3-2420) was not in the picture I had judged. In the newer one the shade is about as bright as the same ground in the original. Leave it.
- **Hard leaf edges** are what one sees most and what costs most. After Christmas, with the engine rebuild.

| | who sees it | what is missing | low | mid | high | needs | order |
|---|---|---|---|---|---|---|---|
| Paler colours | everybody, outdoors by day | one yes | 0 | 0 | 0 | one line of the page | **1** |
| Candle flames | mid and high with a separate card | one look | nothing changes | 0 | 0 | nothing, already in | check tonight |
| Shadow under the bridge | mid, high | nothing urgent | nothing changes | about 0 | about 0 | engine and shader bake | 4 |
| Hard leaf edges | everybody near trees | a second pass over the leaves | no | not timed | not timed | engine bake, perhaps shaders | 3, with rebuild 2 |

(2 in the order is smoother edges on mid, section 3.) Frame costs are read from the code or estimated; none has been timed. None of the four needs new assets, memory or downloads, touches multiplayer, or raises a licence question.

## 1. Paler colours

**Now.** The last pass over the picture, `main()` in `openmw/files/data/shaders/adjustments.omwfx`, lifts red, green and blue each by itself (`gamma = 1.2` in `play/index.html`). That pulls the three together. On mid and high with a separate card `adjLightExposure()` also dims a clear noon to 0.90.

**Mend.** `?daycolour=1`, setting `web day colour`, uniform `uKeepColour`: the brightest of the three is lifted, the others keep their proportion; noon is dimmed to 0.97 only. The switch is the entry `daycolour` in the page's table (`tiers: ''` becomes `'low mid high'`).

Seyda Neen, the creek's bank at noon. "Original" is our engine imitating it (measured, `fa9f1157`), "now" is measured (low `fa9f1157`, high `60271e3a`), "with it" is computed with the pass's own formula. In brackets the strength of the colour, 1 - smallest / largest.

| | original | low now | low with it | high now | high with it |
|---|---|---|---|---|---|
| sunny bank | 41, 34, 24 (.41) | 57, 49, 36 (.37) | 57, 48, 33 (**.42**) | 54, 48, 37 (.31) | 57, 50, 36 (.37) |
| ground beside it | 37, 30, 21 (.43) | 53, 45, 33 (.38) | 53, 44, 30 (**.43**) | 53, 49, 39 (.26) | 56, 51, 39 (.30) |

On high the rest is haze and soft light over the picture. The brightness stays at 1.2, so caves and nights do not get darker.

**Cost.** Low, mid, high: 0 or less, one power instead of three for each picture point (read). WebGL2 and WebGPU alike.
**Risk.** Pale walls and white haze glare a little more on mid and high. Lamps turn slightly more orange. No pair in cloudy weather and none of low at night. **Way back:** `[fx] off = ["daycolour"]` in the server's config.

## 2. Candle flames

**Now.** 254, 222, 206 on mid and high, against 255, 255, 99 in the imitation; low 255, 252, 114 (measured, `fa9f1157`).

**Cause.** `adjFilmic()` in the same file. Several layers of flame are added up, so red reaches more than twice full brightness. The film curve then faded everything above full straight to white.

**Mend, already in** (`60ea44ebd`, OT3-2898, after that picture): it fades to the colour the original's clipping leaves. **Computed** for a flame that fits both measured pictures: 254, 221, 205 before (measured 254, 222, 206), **254, 221, 125 now**; with `daycolour` 254, 215, 109. That is yellow with a touch of orange.

**If the picture says no:** the next smallest step is to stop a flame's sum at its own colour before the curve, in the engine; after Christmas.
**Cost.** 0; a bounded colour instead of white (read). WebGL2 and built-in graphics have no curve and always had yellow flames. **Risk:** none known. **Way back:** `[fx] off = ["lampcolour"]`.

## 3. Hard leaf edges

**Now.** `openmw/files/data/meshfixes/meshfixes.yaml` (`alpha: test`) cuts leaves out instead of blending them, so that their cards can be merged: 5 or 6 draws a tree instead of 53 to 60. That is why the edge is hard, on every tier.

**Mend.** Draw the merged leaves a second time, blended, only where the first pass left the soft rim. Modelled: the difference from the original's leaves falls from 22.1 to 9.3 (Bitter Coast) and from 13.4 to 9.5 (Ascadian Isles). Details in [`leaves-black-cards-and-soft-rim.md`](leaves-black-cards-and-soft-rim.md).

**Cost.** Low: no, its main thread is full. Mid and high: 10 to 42 draws more, the leaf cards tested once more (half a screen at worst), 4.5 to 6.6% of the picture blended. Not timed.
**Risk.** If the second draw does not lie exactly on the first, wind included, the rim flickers. Haze behind a leaf shines through its rim. Whether the shader bake covers every plant is not checked.
**Needs:** engine rebake, perhaps a shader bake. Best in rebuild 2, which has the list of leaves at hand.

**A smaller step before it:** the better edge smoothing (`smaa`, 0.3 ms and 17 MB, estimated) is on high only. If tonight's pictures of high please, the page can give it to mid too (`tiers: 'high'` becomes `'mid high'`), once mid's cost is measured and its shaders are known to be baked. It rounds the steps, it does not bring the fine twigs back.

## 4. The shadow under the bridge of Seyda Neen

**Corrected.** I had called it nearly black from a picture of `fa9f1157`. That build counted shade twice; the mend `2b6d0d6ff` (OT3-2420) came later. Same view, measured:

| | original (no shadow there) | high, `fa9f1157` | high, `60271e3a` |
|---|---|---|---|
| shade, upper part | 23, 21, 10 | 19, 19, 16 | 24, 24, 21 |
| shade, near the water | 34, 28, 18 | 21, 19, 16 | 25, 23, 20 |
| sunny bank | 41, 34, 24 | 57, 51, 40 | 54, 48, 37 |

**Why it still looks dark:** the ground there is painted dark, and the sunny bank beside it is a third brighter than the original's. The light itself is right: near the water half of it is left in the shade, and at a clear noon the sky alone gives 35 to 50% (computed).

**Possible mend.** Let a fifth of the sun through every shadow: a lower limit on `unshadowedLightRatio()` in `openmw/files/shaders/compatibility/shadows_fragment.glsl`. Computed: 25, 23, 20 becomes 29, 26, 21. One more operation for each picture point in reach of the shadow map.
**Risk.** All shadows get weaker, also those of people indoors and by moonlight, which are liked as they are. The shadow the effects after the scene work out for themselves (`contact`, `ssao`) would no longer match. **Needs** engine and shader bake.
**Advice: do not.** Look at the new picture; the edge is as sharp as one of the sun's shadows should be.

## 5. What the maintainer has to decide

1. **`daycolour` on for Christmas or not** (row 71). I recommend yes on every tier, if tonight's pairs `docks-noon`, `balmora-noon`, `balmora-moon` and `mages` please. Deadline for the page: 24 December, 08:00 UTC. Without an answer it stays off.
2. Nothing else before Christmas. Leaves come with rebuild 2, the bridge stays.

**Not looked at:** snow and white walls with `daycolour`, any of it on the maintainer's own screen beside the original program.
