# Past the active grid: the lamps vanish, the banners and striders freeze (OT3-1065, pass 40)

> **Rebuild (pass 328): cheaper, steps 2 and 3.** Lamp posts from afar (PL1) are ordinary parts in step 2; frozen banners and striders (PL3, PL4) are animated and wait for step 3.

**Priority: P2** (PL1, PL2), **P3** (PL3, PL4). Realism track, night and distance. Next to
`lights-exterior-lamps-day-night.md` (what the lamps light near the player), `windows-daylight-night-glow.md`,
`smoke-steam-plumes-lit-wind-distance.md` (SM5: far plumes as cards), `water-falls-fountains-mist.md` (WF6),
`effects-forcefields-ghostfence-akulakhan-crater.md` (FF2: shader-time scroll; RC1), `vegetation-wind-sway.md` and
`terrain-composite-map-lod-border.md`. Notes only. Measured on the retail masters and BSAs (read-only) with scratch
readers that are not in the repo, and on the engine code. No run.

Answers the queue's "paged activators whose animation freezes" and part of "lamps on walls and platforms", as one
rule: what object paging keeps, strips and drops for every record type that is placed outdoors.

## What the code does

- **The active grid** is the player's cell and its 8 neighbours (3 x 3 cells of 8,192 units). Its objects are loaded
  as live scene nodes. On the web the edge of the grid is 4,096 to 12,288 units from the player, depending on where in
  the cell the player stands. The view reaches 8,192 units on low, 12,288 on mid and 16,384 on high
  (`play/index.html:3372-3374`), with `distant terrain`, `object paging` and `object paging active grid` on
  (`:3418-3420`).
- **Beyond the grid, only paged types are drawn.** `typeFilter` (`apps/openmw/mwrender/objectpaging.cpp:60-80`)
  pages `STAT`, `ACTI` and `DOOR` into every chunk, and `CONT` only into chunks smaller than 2 cells (in practice out to
  about 16,384 units, so the flora reaches every tier's view distance). **`LIGH` is not in the list.** Nor are actors
  and items, which is expected.
- **What a paged copy keeps** (`CopyOp`, `:182-360`): the meshes and their state sets, in the pose the file stores.
  (Corrected 2026-12-24, OT3-1402: cull callbacks are kept, so what an auto-play mesh does to its material or texture, the
  Ghostfence's and the Vivec falls' scroll among it, goes on; what is lost are the update callbacks.)
  It **drops** every particle system and particle processor (`:208-211`, `:338`), every update and cull callback
  except the billboard one (`:359`, `:268-292`), so `NiKeyframeController`, `NiUVController`, `NiAlphaController`,
  `NiVisController` and flip controllers all stop. A `Sequence` keeps its current child (`:245-251`); skinned and
  morphed shapes fall back to their source geometry (`:341-344`).
- **Inside the grid**, a model that needs update traversal (any controller or particle system) is never merged into
  the near chunk (`:784-791`); it is drawn live by the cell. So every animated object **swaps** from its frozen paged
  copy to its live copy when its cell joins the grid, and back when it leaves.
- **The size cut.** Beyond the grid an object is skipped when its bound radius is less than its distance times
  `minSize x 0.3` (`:802-807`, `object paging min size merge factor = 0.3`). With the page's `minSize`
  (0.02 low, 0.01 mid, 0.005 high), a 35-unit lantern would be cut beyond about 5,800 units on low, 11,700 on mid and
  23,000 on high.

## What is placed outdoors (all three masters, deleted references skipped)

| record | outdoor placements | beyond the grid |
|---|---|---|
| `STAT` | 119,134 | paged; 8 of them animated (`ex_lavaspark01/03`, `furn_mist256`, `ex_vivec_p_water_01`) |
| `CONT` | 22,677 (17,401 flora, 3,174 kollop shells) | paged in chunks under 2 cells: visible to the view distance |
| `ACTI` | 3,224, **1,419 of them animated** (88 models) | paged, frozen, particles dropped |
| `LIGH` with a model | **731** (plus 2,312 model-less lights) | **not drawn at all** |
| `DOOR` | 1,218, none animated | paged |

### The lamps (731)

| model | placements | look |
|---|---|---|
| `light_de_streetlight_01` | 237 | iron post with **emissive paper panels** (`Tx_Misc_lantern_paper_02`, emission 1.0) |
| `light_com_lantern_02` | 104 | glass lantern with a flame particle |
| `light_de_lantern_03` | 77 | Dunmer paper lantern, emissive panels |
| `light_paper_lantern_01` | 73 | paper lantern, emissive (emission 1.0) |
| `light_torch_01`, `light_tikitorch00`, `light_pitfire00`, `furn_de_firepit_f(_01)`, `light_fire*`, `light_logpile10`, `light_dae_brazier00` | 57, 24, 26, 36, 7, 2, 4 | flame and spark particles |
| 17 other lanterns and candles | 85 | mostly emissive paper or glass |

By settlement: Ebonheart 51, Sadrith Mora 39, Balmora 39, Tel Aruhn 25, Suran 23, Caldera 19, Tel Branora 18, Vos 18,
Uvirith's Grave 18, Tel Vos 17, Wolverine Hall 16, Tel Mora 15, Molag Mar 13, Dagon Fel 13, and about 120 over Vivec's
cantons (Redoran 22, St. Olms 17, St. Delyn 17, Arena 16, Foreign Quarter 14, ...).

**So at night a town 1-2 cells away has no lamps.** The walls and the roofs are there (paged statics), the windows
are there (static meshes), but every streetlight, lantern, torch and brazier ends at the grid line. Walking toward
Balmora or along Vivec's waterfront at night, the lamp posts and their glowing paper pop into view one cell at a time,
4,096 to 12,288 units in front of the player. On high this is well
inside the view (16,384); on mid it is the outer half of the view. The near-player look is the lamps note's subject;
this note is about the horizon. In reality, the lamps of a town are the first thing seen of it at night, and they
read at any distance a building does.

### The frozen activators (1,419)

| class | placements | what stops past the grid | covered by |
|---|---|---|---|
| lava planes (`in_lava_1024`, `_256`, `_oval`) | 346 | the crust scroll | lava note, FF2's shader-time scroll |
| plumes, vents, steam (`ex_volcano_steam`, `terrain_lava_vent*`, chimneys, `steam_lavariver`) | 347 | dropped | SM5 |
| Ghostfence sheets and sparkle | 197 | scroll; sparkle dropped | FF2, GL3 |
| falls and mist (`ex_vivec_waterfall_*`, `ex_waterfall_mist*`) | 180 | scroll; mist dropped | WF6 |
| ashmire pools | 78 | scroll; bubbles dropped | MP1 |
| **banners and flags** (53 models: `ex_v_ban_*`, `furn_banner*`, `furn_bannerd_*`, `act_banner_tel_*`, `furn_imp_flag_01`) | **246** | the keyframed flutter (3 `NiKeyframeController`s each) | **new: PL3** |
| **silt striders** (`a_siltstrider`, `r\siltstrider.nif`) | **9** | the 53 s breathing idle (51 keyframed parts; its arms are skinned) | **new: PL4** |

The banners hang still past the grid, which is right in a calm and wrong in an ashstorm. More visible is **the swap**:
the paged copy shows the file's rest pose, and the live copy runs its loop from wherever the cell load starts it, so
each banner and each strider can jump when its cell enters the grid. The animated strider's parts reach about 950 units
from its origin, and the ports sit at the grid's edge for anyone walking up to them. (The 19 placed
`x\ex_siltstrider_0*` copies are plain statics with no animation, so they do not jump.)

**Corrected 2026-12-25 (OT3-1408, after OpenMW !5930).** The paged copy does not show the file's rest pose where a shape is
skinned: it is the mesh as stored, without its bones. Read from the files:

| model | stored (what is drawn from afar) | in the pose of its bones |
|---|---|---|
| shop signs, town and temple banners (`furn_banner*`, `furn_bannerd_*`, `act_banner_*`, `furn_imp_flag_01`) | flat: 0 high, 128 long | hanging: 128 high |
| `ex_v_ban_*` (Vivec) | upright, 10 thick | the same, bent by up to 24 units: next to no difference |
| `r\siltstrider.nif`, the 3 `Arms` shapes of 88 | 242 to 695 units **below its feet** | under its head, 549 to 1,002 up |

`[Terrain] object paging pose` (`?farpose=1`, off) poses them. `?swapease=1` eases out of the pose of the bones, so it needs it.

## What goes wrong for realism

1. **Towns go dark at the horizon.** Real night views are dominated by point lights: a lit street is visible
   kilometres away as a row of glints even when its buildings are not.
2. **Pop-in of lit objects.** A lamp appearing at 6,000 units is more noticeable than a rock appearing, because at
   night it is the brightest thing on screen.
3. **Cloth that freezes, then jumps.** Distant cloth may be still, but a pose jump at a fixed line reads as a game.

## Improvements

- **PL1 (P2, mid and high): page the lamp meshes.** Add `REC_LIGH` to `typeFilter` (far = true) and to `getModel`
  (`store.get<ESM::Light>()`). The paged copy is the lamp's mesh only: the light source is added by
  `MWClass::Light` at cell load, never by the mesh, so paging adds no lights and no light-list cost. Particles are
  dropped as for every type (the flames come back with SM5's card path). Exempt `LIGH` from the size cut's first
  stage (keep it only for `STAT`), or the 20-40-unit lanterns are cut again on low. In the active grid they stay
  live (a `LIGH` is a dynamic object: `:753` only merges `STAT` there anyway). Result: the posts and the paper panels
  are on the horizon by day and night. Emissive panels are 1.0 already, so they read as lit at night with no change.
- **PL2 (P2, high; mid optional): night glints for distant lamps.** For each paged `LIGH` with `Fire` or a non-zero
  radius, emit one point into a per-chunk `GL_POINTS` drawable (position at the light's mesh origin plus its
  `AttachLight` offset, colour from `LHDT` colour, size from the radius: `clamp(radius / 128, 1, 4)` pixels), drawn
  after the opaque pass, additive, depth-tested, with intensity `nightFactor x (1 - fog)`. This is how real cities
  read from afar, and it costs one draw per chunk. With OT3-1110 (HDR) the points can feed the bloom. Keep it
  vanilla-looking: a 1-3 pixel warm dot, no star filter.
- **PL3 (P3): banners and flags past the grid.** Two parts. (a) The swap: in the live copy, start each banner's
  keyframe loop at time 0 (the rest pose) and blend in over 1 s
  (`Animation::play` start key; the paged copy shows the rest pose too). (b) Optional motion: tag the 53 banner and
  flag models in the mesh fix list as `sway: cloth`, which `vegetation-wind-sway.md`'s vertex path already provides
  (height-weighted displacement driven by the weather's wind). Paged copies keep their state set and `osg_SimulationTime`,
  so the cloth moves with no callback.
- **PL4 (P3): striders' swap.** Same as PL3 (a) for `r\siltstrider.nif`: start the live idle at its first key and
  blend over 2 s. The 51 controllers are rigid nodes, so no skinning is involved.

## Risks

- **Look.** PL1 adds objects that vanilla Morrowind never drew past its grid (vanilla had no distant objects at all),
  so it is the same step `distant terrain` and statics paging already took. PL2 is a new element: A/B behind
  `?lampglints=0`, and if the maintainer finds it too modern, drop it and keep PL1.
- **Multiplayer:** none: client-side visuals, and the paged copy honours per-character `Disable` through the ref
  tracker (`:796-799`). A lamp a player picks up (`LHDT` flag `Carry`, 0x2: 141 of the 731 outdoor placements) would leave its paged copy
  behind until the chunk is rebuilt; exclude carryable lights from paging (they stay grid-only, as today).
- **Browser cost:** 590 lamp meshes island-wide (731 less the carryable ones), a few dozen per chunk, merged by the pager; the points are one draw
  per chunk.
- **Licence:** none.

## HOW-TO

1. **PL1.** In `apps/openmw/mwrender/objectpaging.cpp`:
   - `typeFilter`: add `case ESM::REC_LIGH: return true;`.
   - `getModel`: add `case ESM::REC_LIGH: return store.get<ESM::Light>().searchStatic(id)->mModel.getNormalized();`.
   - In `collectESM3References`, skip a `LIGH` whose record has `ESM::Light::Carry` (it can be taken).
   - In `createChunk`, for `type == ESM::REC_LIGH` skip the first-stage size cut (`:802`) and the merged-stage cut
     (`:893`), or use `minSize x 0.1` for them.
   - The ref tracker needs no change: lights already register with the cell store.
   Test: a unit test in `apps/openmw_tests/mwrender/` (or a page check) that a chunk built over Balmora's cells
   contains the `light_de_streetlight_01` instances, and that a carryable lantern is not in it.
2. **PL2.** New `apps/openmw/mwrender/pagedlamps.{hpp,cpp}`: while `createChunk` walks the refs, collect
   `(position, colour, radius)` for each paged `LIGH` and build one `osg::Geometry` of `GL_POINTS` with
   `osg::Point` size from a vertex attribute (`gl_PointSize` in a tiny `lampglint.vert/.frag` pair under
   `files/shaders/compatibility/`). Uniforms: `nightFactor` from `WeatherManager` (the same value the windows note
   uses), fog from the existing fog uniforms. Add the pair to `wasm-build/webgpu/permutations.mjs` (WebGPU has no point
   size above 1: draw instanced quads there instead). Setting `[Shaders] web lamp glints`, the page sets it on high,
   `?lampglints=0` off.
3. **PL3/PL4.** In `apps/openmw/mwrender/animation.cpp` (`ObjectAnimation`), for models tagged `syncstart: true` in
   `meshfixes.yaml` (the banner, flag and strider meshes), start the `idle` group at its start key and fade the
   controller weight in over `blend` seconds. For PL3 (b), add `sway: cloth` to the 53 banner and flag meshes once the
   sway path exists.
4. **Prove it** (engine rebake). s1280 poses at 23:00 on high and mid: Balmora from the Odai bridge facing south
   (1.5 cells), Vivec's Foreign Quarter from the sea at 2 cells, Ebonheart from the Vivec bridge. Read: the count of
   pixels above 0.8 luminance in the town's bounding box before and after (expect 0 before beyond the grid edge).
   Walk-in pose: 8 frames over 4 s walking toward the Balmora strider and the Vivec banners across the grid line,
   frame difference localised at the strider before PL4, none after. Day pose: Balmora at noon from 1.5 cells, the
   posts visible.

**Cost per tier:**

| | low (vd 8,192) | mid (vd 12,288) | high (vd 16,384) |
|---|---|---|---|
| PL1 | almost nothing: the grid fills most of the view; a few lamp meshes in the merged chunks | +1-3 merged draws per town chunk, under 0.1 ms | same as mid, more chunks |
| PL2 | off | optional, 1 draw per chunk | on: 1 draw per chunk, a few hundred points, under 0.05 ms |
| PL3/PL4 | CPU only, at a cell load | same | same |

No download: the lamps are retail meshes the player already has. Effort: PL1 1 day; PL2 2-3 days with the WebGPU quad
path; PL3/PL4 1-2 days. All need an engine rebake.

## Implementation spec (pass 57, OT3-1406): PL1

Lines at `1d69b3510`, all in `apps/openmw/mwrender/objectpaging.cpp`. PL2 (OT3-1407) is a LOOK CALL and is not specced
here; PL3/PL4 stay P3.

| step | function (line) | change |
|---|---|---|
| 1 | `typeFilter` (:60-80) | `case ESM::REC_LIGH: return sWebPageLamps;` (a file-static bool read once from the setting, web only) |
| 2 | `getModel` (:91-115) | `case ESM::REC_LIGH: return store.get<ESM::Light>().searchStatic(id)->mModel.getNormalized();` |
| 3 | `collectESM3References` (:552), where each ref's type is known (the `typeFilter` calls :586/:611/:638) | skip a `LIGH` whose record has `ESM::Light::Carry` (loadligh.hpp:31) or a zero/marker model: the paged set is the 590 non-carryable outdoor lamps |
| 4 | `createChunk` (:660): the size-cache test (:740) and the first-stage cut (:803) | for `type == ESM::REC_LIGH` use `minSize * 0.1f`, so 20-40-unit lanterns survive on low and mid |
| 5 | the active-grid branch (:753) | none: it already merges only `STAT`/`STAT4` in the active grid, so live `LIGH` objects keep their lights and flames |

- **What is not changed:** no light source (lights come from `MWClass::Light` at cell load, never from the mesh), no
  particles (paging drops them for every type), no light-list cost (paged chunks get the same cut as any chunk).
- **Switch:** `[Terrain] web page lamps = true` (settings-default.cfg + `categories/terrain.hpp`), page `?pagelamps=0`.
  On every tier: the cost is 1-3 merged draws per town chunk (note table above), inside the noise.
- **Tests:** host check that `typeFilter(REC_LIGH, true)` follows the setting, and a source check in
  `server/test/` (`webgfxsettings.test.ts` for the key; a grep that `REC_LIGH` is in `getModel`). A chunk-content test
  needs ESMs: skip when `play/mwdata` is absent.
- **Parity check:** inside the active grid nothing may change: s989 at Balmora street with `?pagelamps=0` vs default,
  per-view frame diff under the run-to-run spread (the grid's live lamps are not paged). Outside the grid: the posts
  appear (that is the change).
- **Measurement target:** s1280 at 23:00 and 12:00 from 1.5 cells out of Balmora (pose `balmora-odai-south`, new),
  2 cells off Vivec's Foreign Quarter and from the Vivec bridge to Ebonheart: pixels above 0.8 luminance in the
  town box beyond the grid edge go from 0 to > 0 at night (emissive panels) and the posts are visible by day.
  s992 `draws` +1-3 per town chunk, frame p50 within +0.1 ms on mid (`perf-budget.md`: cost-saving tiers only if
  free; this is a look change at near-zero cost, so the low-tier default needs s989 to show +0).
- **Risks:** look (vanilla never drew past its grid; the maintainer approved distant objects already), a paged
  lamp left behind after a player takes a non-carryable lamp (impossible: step 3) or disables one by script (the
  ref tracker already hides disabled paged refs). Engine rebake; no peer change.
- **Harness runs:** batch item 19 in `SESSION-LOG.md` (pass 57).

**Re-checked at 84a1a3eba (pass 96).** `objectpaging.cpp:60-80`, `animation.cpp` (OT3-1538's +21 lines are in the transparency code, not the light attach), `terrain.hpp`: hold. Page refs fixed above: tier table 3372-3374, `distant terrain`/`object paging`/`active grid` 3418-3420. Tonight's merges: OT3-1548's ?cacheexpiry interacts with PL1 (paged lamp chunks are cached like other paged chunks): same value both sides of the A/B. OT3-1546's ?lightquad changes the near lamps PL1 must match at the active-grid border: run PL1 stills with lightquad off. OT3-1549/1555: none.
