# To build: rows 1 and 3 of the January plan (pass 358)

OT3-1065, notes only, 2026-12-23. Read on the integration tip `7b60cefda`. **There is nothing to build: the engine and shader work is done and in the build. What is left is one word per look on the page, one word in a test, and a yes.** **Done on 23 December** for `daycolour`, `suncap`, `peoplecap` and `roomshape` (branch `ot3-fan-looks-on`), `roomshape` on low and high only, `suncap` not on high with a separate card; `lowfog` stays off.
Rows 4 (`wind`) and 6 (`shore`) of the plan are switched on the same way, see section 4.

## 1. The change

In `play/index.html`, `omwOutdoorLooks()` (about line 3572), each look has `tiers: ''`. Put the tiers in:

| look | from | to | what it writes | where it acts (already built) |
|---|---|---|---|---|
| `daycolour` | `''` | `'low mid high'` | `web day colour = true` | `mwrender/postprocessor.cpp`, uniforms `uKeepColour` and `uKeyStrength` of the last pass |
| `suncap` | `''` | `'low mid high'` (asked for low, medium and built-in graphics; the engine leaves it alone where the scene is HDR) | `web sun cap = true` | `mwrender/renderingmanager.cpp:966`, a value in a uniform |
| `peoplecap` | `''` | `'low mid high'` | `web people cap = true` | `sceneutil/lightmanager.cpp:181`; the inventory figure in `mwrender/characterpreview.cpp:323` |
| `roomshape` | `''` | `'low mid high'` | `web room shape = true` | `mwrender/renderingmanager.cpp:708`, two colours when a room loads |
| `lowfog` | `''` | `'low'` | `web early fog start = 0.4` | `mwrender/webfog.hpp`, `earlyFogStart`; called in `fogmanager.cpp:89` |

- **Shaders:** none changes. All five are values, not shader variants, so nothing is baked, no budget is touched, nothing has to go out, and the prepared list of shaders stays good.
- **Data:** none.
- **Deploy:** page only. The engine pin stays. `[fx] off = ["name"]` in the server's config takes each back without a deploy; `?name=0` does it for one player.
- `lowfog` is written only on low, and only while `volfog` and `modernfog=0` are not asked for (about line 6406). Leave that condition.

## 2. The tests that go red, and are the proof that the switch arrived

Change them first, see them fail, then change the page.

- `server/test/outdoorlooks.test.ts`, table `LOOKS`: `tiers: []` becomes the same tiers as above. It checks each tier, `?name=0|1`, the `[fx] off` list and an integrated card.
- `server/test/lowfog.test.ts`, line 40: `v('tier=low')` becomes `['0.4', true]`.
- Unchanged and still green: the rest of `lowfog.test.ts` (nothing within 3,072 units, thick weather alike), `fx-telemetry.test.ts`, `lightlooks.test.ts`, `outdoorplan.test.ts`.

## 3. What decides, and what must not change

| look | the two pictures | yes if | no if |
|---|---|---|---|
| `daycolour` | s2005 `S2005_LOOKS=daycolour`: `docks-noon`, `balmora-noon` | bluer sky, greener moss | pale stone glares; the night or a room gets darker |
| `suncap` | s2005 `S2005_LOOKS=suncap`: `seyda-noon`, `skaal-noon`, low; step `laptopcap`: the same and `balmora-noon`, laptop settings | snow and faces show their texture | the sunny side looks flat |
| `peoplecap` | s2005 `S2005_LOOKS=peoplecap` | the holder's skin has detail beside the torch | the torch looks weak |
| `roomshape` | taken on low, two tombs, `65b8c54f`: median 35 to 31 and 33 to 30, bright end 50 to 56 and 47 to 54 (of 255); **high (step `light2`): the same middle values, the lit wall 21 to 27% brighter, the dark side 20 to 24% darker, a yes from me** | edges and corners read | the dark side is lost. **On low one of three judges said no for that reason**, so ship mid and high first |
| `lowfog` | s2009 `OUTDOOR_LOOKS=lowfog OUTDOOR_TIERS=low`: `lowfog-coast`, `lowfog-cloudy` | hills fade over a distance | haze lies over the village in cloudy weather, which is 60 of 100 rolls there |

- **Numbers to hold:** frame time the same within the scatter of the run. `roomshape`: low 1.0 to 1.0 and 1.1 to 1.1 ms of card, high 2.4 to 2.4, 2.7 to 2.7, 3.4 to 3.3 (measured, test card). The others are read, not measured: 0.
- **Must not change:** `lowfog-fog` (thick fog) has to be alike before and after; indoors nothing from `lowfog` or `suncap`.
- **Smallest version worth shipping alone:** any one of the five. They do not depend on each other. If only one: `daycolour`, everybody sees it all day.
- **Fifteen minutes of work each**, after the yes.

## 4. The other two finished looks

- **`wind`** (row 4): on for low since 23 December; for the others `tiers: 'low mid high'`. **It makes pipelines of its own, though no shader** (a plant's vertex carries one number more; `sceneutil/windsway.cpp`), so the prepared list has to know it. The night's recording has `wind=1` in its second leg, and that of low has it in every leg.
- **`shore`** (row 6): `tiers: 'low mid high'`, a uniform in the water (`renderingmanager.cpp:1229`). On low 0.6 ms of card (computed), paid by `aniso=8`; so on low both go in together or neither.

## 5. The WebGPU rebuild

Rows 1 and 3: the values go along; nothing to do in either order. `wind`: the rebuild's lead answered (by reading, `3140684c5`) that the sway **is carried over**, not kept back: it uses the same baked shader text, and the wind values are in its frame block. Leaves that are blended or cut out stay on the old path in step 1 anyway, so a tree can stand half on each path.
**If `wind` is on when step 1 is tried, one tree in the wind belongs on its list of pictures.** The plan's fear that the trees would stand still again after step 2 is withdrawn.
