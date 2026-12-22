# Pending maintainer decisions, OT3-1065 (tidied pass 287, section A updated pass 298, 2026-12-10, head `326459c9b`)

One screen: what is live, what ships in hotfix 15, what waits for a yes. Row numbers (1-38) are stable and match the
full table in the Archive below. Diffs: `~/opentes3-work/gfx-diffs-combined/` (current file names in the tables here;
`.preNNN`, the un-suffixed `rank2-all`/`rank7-hidpi-hu1`/`sw2-pcf-cascade0`/`t012-travel-prefetch`/`skin1-wrap-rim` and
`sw2-pcf-cascade0-r2` are superseded). Proof rule: GPU proofs on `HARNESS_LANES=1`, off/on A/B pairs per page flag.

**Live:** WebGPU default renderer (row 29, config, 2026-12-09); hotfix 13 items (`541aa95e601e`); AA checks (row 18).
**Hotfix 15 (committed on OpenTES3, decided yes, unproven until the proof window `~/opentes3-work/hotfix15-graphics-proof.txt`):**
god rays + haze (`355639e45`), real water + HDR + SSAO (`8be17efb2`), iGPU cap (`3cf6baf4a`), materials.yaml warm-up
(`cd3742f4b`), FXC loop fix for eyeadapt/godrays/ssao (`4b68e5eb0`). Cut order if over budget: high SSAO > HDR > god
rays > water; mid SSAO > HDR > water > haze. Watch after ship: `hotfix15-watch.md`.
**Rank1-all (row 1) now ships in hotfix 15** (pass 289), with the served `[fx] off` switch and fx=/fam= telemetry; proof window
`hotfix15-proof-window.md` (~6 h 45 min, 1 lane). **Pass 298:** hotfix 15 now carries round 2 in full (rows 4, 5, 22/37, 25, 33, 34, 36, 38, bloom) and procedural grass OFF.
**Next ask:** hotfix 16 = round-3 stack + rows 46/47 + grass default (`hotfix16-plan.md`); still open: 7 localmap (24, travel prefetch, landed `a79c1ea07`).

## Waiting for the maintainer now (pass 326, 2026-12-22), in plain words

**Ordered by the maintainer on 2026-12-22, so no longer a question: rows 66, 67 and 68, and the roadmap of row 70** (each step has its own agent; everything lands behind a switch). **One thing in row 66 is still yours:** the legal question. Please answer it before play order is switched on for the hosted Morrowind files; our own pack does not wait for it.

**Answered on 2026-12-22:** rows 60 and 61, the sea follows the wind on every tier (yes, `12806a225`). The far sea (row 61) hangs on the same switch and has not been seen in a picture yet.

The pictures for rows 60 to 63 are taken; what they show is in [`pictures-2026-12-22.md`](pictures-2026-12-22.md). Look questions for the Christmas release need an answer by 23 December, 18:00 UTC. Without one, a look stays off.

| row | question | what a player gets | recommendation |
|---|---|---|---|
| **66, legal part** | May the hosted Morrowind archives have their files in another order? Every file stays the same, byte for byte; only its place in the container changes. `docs/LEGAL.md` speaks of "repacked textures", so it is your call | a new player's first loads take about a quarter of the time, on a test bench: 246 s becomes 61 s on 10 Mbit/s, 52 becomes 13 on 50 ([`loading-archive-order.md`](loading-archive-order.md)) | **yes** |
| 63 | No people's shadows indoors on the **low** tier? | rooms run a little faster (not measured). In Arrille's shop no loss can be seen, now in two builds. The second room proves nothing yet: its shadows were missing on both sides again, a fault whose fix (`124d1bbf7`) was not in the build | yes |
| 45, 62 | Grass, and grass as dark as the ground under it? | **cannot be judged:** with `?grass=1` the game draws giant plates and no grass (OT3-2494) | leave both off for Christmas; ask again when grass draws right |
| 68 | May the **low** tier spend up to 3 ms of graphics time, never main-thread time? The rule today is "nothing at all". **Ordered 2026-12-22**: the savings and looks are in code, all off | low gets a shoreline, haze and stars, and still holds 30 fps; haze and stars cost more than first thought ([`low-tier-looks.md`](low-tier-looks.md), first section) | one at a time, each after s2097 on a small laptop; shoreline first |
| 73 | On **low**, fewer drop rings on the water in rain (two grids, OpenMW's own default, instead of five)? | 7 ms less in rain by the sea on a small laptop (computed), the largest saving there is; the sea looks a little calmer in rain | yes, after the picture of s2009 (`rainlite`) |
| 74 | On **low**, ground at a flat angle a little softer from about 20 m on (anisotropy 8 instead of 16)? | 0.3 to 0.6 ms (computed), which pays for the shoreline | yes, if you do not see it with `?aniso=8` |
| **47** | You approved shafts of light indoors on the mid tier. **May we take that back?** | nothing is lost: the draft looks for bright window panes, and in Morrowind's rooms they are dark, so it would draw streaks from candles and lit walls. The high tier had the same fault until today (OT3-2146) | **yes, take it back**; real shafts are step 11 of [`roadmap-after-christmas.md`](roadmap-after-christmas.md) |
| 71 | Our colours are paler than the original's, because the page brightens the picture (1.2, the original is 1.0). Change it? | stronger ground, leaves and sky; at 1.0 nights and caves would be as dark as in the original, where an eighth of a shaded street is nearly black | **keep 1.2 for Christmas.** The grey veil on high and mid is a fault of its own and goes first (OT3-2522). The light agent is building the better way as a switch that is off (`?daycolour=1`): the same brightness with its colour kept, and less dimming at noon. Decide when its before and after pictures are there |
| **72** | Shall people and creatures ease from one movement into the next, instead of snapping? | everybody moves more smoothly: a guard who starts to walk, a friend who draws a sword. The original snaps; OpenMW can do both, and it is switched off in ours. Hits and speed stay the same. An attack's first tenth of a second looks a little different, and a knife thrown at once starts a little further forward or back | **yes, after seeing the films** (s2570), and after two small engine fixes (OT3-2571). The switch is in, off: `?animblend=1` (OT3-2570) |

## A. Decided and shipping (or live)

| row | item | where | state |
|---|---|---|---|
| 69 | chimney smoke and fumarole steam take the light of the hour outdoors (OT3-1296), `?plume=0` ([`what-players-see-up-close.md`](what-players-see-up-close.md)) | commit "CL (OT3-1296)" | **decided: yes (maintainer, 2026-12-22)**; in code, on for every tier, needs an engine rebake; pictures `plume-*` of s2009 not taken yet |
| 65 | light from the big moon at night, mid and high (OT3-1142), `?moonlight=0` | commit `14af5dcad` | **decided: yes (maintainer, 2026-12-22)**; the pictures of build `fa9f1157` bear it out ([`pictures-2026-12-22.md`](pictures-2026-12-22.md) 1a) |
| 1 | rank1-all CPU bundle (OT3-1503/1514/1513/1506/1502/1510), `rank1-all.diff` `fb4978c9dfe0` | coordinator landing; proof `hotfix15-proof-window.md` | hotfix 15, unproven; bar no worse + no visual diff |
| - | served `[fx] off` list + fx=/fam= telemetry | coordinator landing; run 5 of the window | hotfix 15, unproven |
| 2 | iGPU cap IG1/IG4 + FX1 (OT3-1499/1500), `rank2-all-r2.diff` | `3cf6baf4a`; s1614 `cdb44dd97` | hotfix 15, unproven |
| 18 | OT3-1283 AA judge 4% alone (AA1-AA4) | `aaacef533` `686f6bdb5` `5337d9aed` `d120f037c` | live; s1068 run left |
| 28 | god rays (high) + aerial haze (mid/high) by default | `355639e45` | hotfix 15 |
| 29 | WebGPU default renderer | live config `[renderer] webgpu="default"` | live 2026-12-09 |
| 30 | real water by default, mid/high | `8be17efb2` | hotfix 15 |
| 31 | HDR filmic + eye adaptation, mid/high dGPU | `8be17efb2` (+ `4b68e5eb0` FXC) | hotfix 15 |
| 32 | SSAO by default, mid/high | `8be17efb2` (+ `4b68e5eb0` FXC) | hotfix 15 |
| - | materials.yaml main-thread warm-up (unblocks 33, 34) | `cd3742f4b` | hotfix 15 |
| 4 | rank6-parity: vanilla interior fog/lamps/underwater range/self-lit FX (OT3-1194/1326/1269/1171/1188/1312) | `0be7c78b3` | **shipping in hotfix 15** (pass 298), unproven; 7 `?x=0` flags |
| 5 | rank6b-iw1: indoor pools lose the fake sun glint, reflect 4 lamps (OT3-1517) | `0be7c78b3` | **shipping in hotfix 15**, unproven; `?iwglint=0` |
| 22/37 | water sky-only reflection (OT3-1692, ws12) | `ea902c1e9` | **shipping in hotfix 15**, unproven; `?refldetail=N` restores RTT size + blur |
| 25 | SH2 softer near shadows, 4-tap PCF cascade 0 mid/high | `876bad92d` | **shipping in hotfix 15**, unproven; `?shadowpcf=0` |
| 38 | actor skin wrap + rim (OT3-1736) | `2107d6268` | **shipping in hotfix 15**, unproven; `?skin=0` |
| 33/34/36 + bloom | PBR-lite, generated maps, bloom, high view distance 24576 (maintainer 2026-12-10) | `d683b2b17` | **shipping in hotfix 15**, unproven; `?pbr=0`, `?genmaps=0`, `?bloom=0`, `?vd=N` |
| 44 | procedural grass (round 4 groundcover), OFF by default | coordinator landing | **shipping in hotfix 15 OFF**; trial `?grass=1`; default-on is a hotfix 16 decision after its measurements |

## B. Ready for a yes (diff or flip written, nothing applied)

| row | item | diff / flip | cost | note |
|---|---|---|---|---|
| 22 = 37 | OT3-1692 water sky-only reflection | `ws12-water.diff` | saves 0.2-1 ms, -7.5 MB | WGSL regen |
| 33 | PBR-lite by default | `PBR_TIER_DEFAULTS = true` | +1.0 / +2.0 ms | **ON for hotfix 15** (maintainer 2026-12-10; iGPU off, [fx] off `pbr`) |
| 34 | generated normal + gloss maps | `__genNormals` -> `TIER.genNormals` | ~0 ms, +48/+96 MB | **ON for hotfix 15** (maintainer 2026-12-10; iGPU off, heads excluded by NormalGen::classify, [fx] off `gennormals`) |
| 35 | bloom on HDR, mid/high | TIER `bloom` + chain push | +0.3 / +0.6 ms | **ON for hotfix 15** (maintainer 2026-12-10, OT3-1107; with HDR only, iGPU off, [fx] off `bloom`) |
| 36 | high view distance 24576 | TIER high `vd` | +1-2 ms high, +100-200 MB | **ON for hotfix 15** (maintainer 2026-12-10, OT3-1768; iGPU 12288, [fx] off `vd24k`) |
| 7 | rank10-localmap (OT3-1526) | `rank10-localmap.diff` | -1..-3 ms on crossings | |
| 24 | OT3-1697 travel prefetch | **landed `a79c1ea07`** (2026-12-22), not baked; Interventions left out; the draft is superseded | 0 ms/frame | no answer needed |
| 26 | PE1 particle freeze off screen (OT3-1720) | `pe1-freeze-offscreen.diff` | CPU only | |
| 27 | TX1 texture-bytes counter (OT3-1724) | `tx1-texture-bytes.diff` | ~0 | telemetry |
| 39 | Round 3 A: distant land quality on high (`round3-candidates.md`): composite map resolution 1024, lod factor 1.5, minSize 0.003 | sharper, closer-detailed terrain and more distant rocks/trees on the horizon | est. +0.3-0.8 ms high GPU, +30-60 MB, far-shore draw calls +5-10%; mid/low unchanged | stacks on row 36's CPU cost; 8 GB memory | **decided yes (maintainer, approved for the build after hotfix 15); ships in hotfix 16.** Draft: `r3-39-distantland.diff` (page only: TIER.distland high; iGPU cap keeps 512/1.0/0.005; `?distland=0`, `[fx] off distland`; fx= telemetry) | s994 far shore + s992 crossing p95, 1 lane, WebGL2+WebGPU; `?compres=`/`?lodfactor=` already exist as off switches. Cut: lod factor first |
| 40 | Round 3 B: wind sway for trees, leaves and banners, mid/high (uniform `windAmount`, per-node tag at load; shadow caster sways the same) | foliage and cloth move in the wind, stronger in storms | est. +0.1 mid / +0.15 high ms (vertex only); 0 memory; **0 WebGPU permutations** | merged paged batches stay still (distant only); shadow swim if the caster is not matched | **decided yes; ships in hotfix 16.** Draft: `r3-40-wind.diff` (lib/util/windsway.glsl in objects.vert + shadowcasting.vert, per-node `windAmount` vec2 + root `windSway`; swaying models left out of active-grid paging; `[Shaders] web wind sway`, mid/high, `?wind=0`, `[fx] off wind`). Scene keys 195 unchanged | s1280 Bitter Coast/Ascadian Isles stills + s989 mid/high both renderers, bar +0.15/+0.25 ms |
| 41 | Round 3 G: shoreline depth tint + soft shore edge (one curve with hotfix-15 uwcolor) | shallow water turns clear turquoise/silt near shore, no hard shore line | ~+0.02 ms; **0 permutations** (uniform `shoreTint`) | double tint with uwcolor/foam; Bitter Coast must stay murky | **decided yes; ships in hotfix 16.** Draft: `r3-41-shore.diff` (water.frag inside the colour-2 Beer-Lambert branch, rides the free `waterLook.w`: no new uniform; `[Water] web shore tint`, mid/high, `?shore=0`, `[fx] off shore`). Scene keys unchanged | s989 coast A/B + s990 Seyda Neen / Bitter Coast stills |
| 42 | Round 3 C: procedural star field + faint Milky Way on the night dome, faded by the existing star opacity | a richer clear night sky; hidden under clouds and storms like vanilla | ~+0.05 ms; no asset licence; **0 permutations** (uniform `starLayer`) | look call (stylised sky) | **decided yes; ships in hotfix 16.** Draft: `r3-42-stars.diff` (sky.frag night pass, `starLayer` uniform + `passSkyDir` varying; `[Shaders] web star field`, mid/high, `?stars=0`, `[fx] off stars`). Scene keys unchanged | s990 clear-night + overcast-night stills both renderers |
| 43 | Round 3 D': SMAA 1x post pass on high instead of edgeaa (TAA rejected for now) | cleaner edges on rooftops, fences and distant silhouettes | est. +0.3 ms high, +8 MB (area/search textures, MIT); **0 shader permutations** (one post-chain entry) | look call vs edgeaa; alpha-tested foliage still needs `antialias alpha test` | **decided yes; ships in hotfix 16.** Draft: `r3-43-smaa.diff` (new `smaa.omwfx`, 3 passes, analytic MLAA area so no area/search textures; loaded in edgeaa's slot by `[Post Processing] web smaa`, the chain string is unchanged; high, `?smaa=0`, `[fx] off smaa`). +3 omwfx keys (smaa edges/weights/blend), all translate + validate, 0 FXC loop hits; scene keys unchanged | s990 edge stills + s989 high both renderers. TAA stays out (motion vectors, ghosting, permutation cost) |
| 44 | Round 3 E: groundcover spike (procedural grass by terrain texture, or a licensed pack via OT3-1129), measure only | grass on Ascadian Isles/West Gash on mid/high | est. +0.5-1.0 mid / +1-2 ms high, memory tbd | content licence; biggest cost in round 3 | **yes to a spike only** (no default) | spike report: s989 high with `[Groundcover] enabled`, density 0.3/0.6, rendering distance 2048/4096 |
| 4, 5 | rank6-parity, rank6b-iw1 | `rank6-parity.diff`, `rank6b-iw1.diff` | ~0 | unblocks HDR interiors |
| 6 | rank7 HiDPI HUD (OT3-1521) | `rank7-hidpi-hu1-r2.diff` | <0.1 ms | |
| 3 | rank5-tod (OT3-1515 TD1+TD3) | `rank5-tod.diff` | 0 | cosmetic |
| 23 | OT3-1693 shared lightning | `sw1-lightning.diff` | nil | needs peer rebuild + 2-client proof |
| 20 | OT3-1450 pair sky band, choice (b) | harness diff | none | harness only |
| 17 | look 1672 interior shadows off on low | `look-OT3-1672.diff` | -0.2..-0.4 ms | changes low default; ride with K34 |
| 10-16 | opt-in looks 1237, 1273, 1288, 1359 (after 1273), 1350, 1233, 1651 (stacked) | `look-OT3-*.diff` | ~0 | opt-in, no demand |

## C. Needs a measurement first

| row | item | measurement |
|---|---|---|
| 8 | K34 low-tier caches (`K34-lowtier-caches.diff`) | **pass 321:** two boots over one route after OT3-1819, compare the end `usedMb` and `jsMb`; the old in-session bar used a wrong counter |
| 9 | K1 unref image (`K1-unref-image.diff`; WebGPU: OT3-1653 `?wgunref=1`) | **pass 321:** `unrefMb=` >= 60 on low and a lower end `usedMb` across two boots; no black textures ([`used-memory-rebase.md`](used-memory-rebase.md)) |
| 1b | FL1 ICO flush (`fl1-osg.diff`, OSG) | builder/deps rebuild, then s989 off/on |
| 21 | OT3-1178 interior actor shadows | s1280 `?noshadow=1` (recommend: keep off) |

## D. Deferred or dropped

| row | item | why |
|---|---|---|
| 19 | TD2 linear-light sky mix | **drop**: moves the sky away from OpenMW/vanilla |
| 37 (SSR part) | screen-space reflections | not built; after row 22 |
| - | OT3-1412 eyeshine, OT3-1649 part 2, pipeline prewarm | plans only, no diff |

---

# Archive (pass 215-286 text, kept verbatim except the cross-reference fixes of pass 287)

## (archived) Maintainer summary (pass 275, 2026-12-09, head `f283e4434`): where the look stands

**Live:** WebGPU is the default renderer on every family that has it (row 29, config, since 2026-12-09 23:3x UTC; WebGL2 on any failure).
OT3-1734 (one-off device loss no longer pins WebGL2 for 14 days) is on OpenTES3 for the next build.

**Pass 280: ship row 2 (`rank2-all-r2.diff`, iGPU cap) in the same build as hotfix 15.** Head turns god rays on for every high-tier
machine, and SSAO's default does not exclude iGPUs; r2 caps shadows/vd, drops god rays and blocks the SSAO/HDR defaults on an iGPU.

**Shipping in hotfix 15 (pass 281, all decided yes; per-player off switch each):** god rays (high), aerial haze (mid/high,
row 28), real water (mid/high, 30), HDR filmic + eye adaptation (mid/high, discrete GPUs, 31), SSAO (mid/high, 32), the
materials.yaml warm-up fix, and the iGPU cap (row 2, rank2-all-r2). One proof window: `~/opentes3-work/hotfix15-graphics-proof.txt`
(s989 combined off/on high+mid x WebGL2+WebGPU; s990 tickets 1306,1335,1110,1192,1115,1186 both renderers; s1613 both legs;
iGPU cap = unit test only, harness gap noted in `~/opentes3-work/gfx-proof-verdicts.md`; since closed by s1614 `cdb44dd97`). Cut order if over: high SSAO > HDR > god rays > water;
mid SSAO > HDR > water > haze.

**Ranked next asks (rows 33-37, ready for a yes; one engine bake carries all, after the materials.yaml warm fix):**

| # | ask (row) | flip | needs | est. cost mid / high |
|---|---|---|---|---|
| 1 | PBR-lite materials (33) | `PBR_TIER_DEFAULTS = true` | warm fix baked | +1.0 / +2.0 ms |
| 2 | Generated normal + gloss maps (34) | `__genNormals` default -> `TIER.genNormals` | warm fix baked | ~0 ms; +48 / +96 MB |
| 3 | Bloom (35) | TIER `bloom` column + chain push | HDR (row 31) on | +0.3 / +0.6 ms |
| 4 | High view distance 24576 (36) | TIER high `vd` | none | 0 / +1-2 ms, +100-200 MB |
| 5 | Water sky-only reflection (37 = 22), SSR later | apply ws12 | none | saves 0.2-1 ms |

Budget: the per-tier bar covers the hotfix-15 five AND these, so the hotfix-15 s989 numbers set the room left. If over,
cut in this order: view distance (36) > bloom on mid > pbrAmbient (high) > generated maps high 2 -> 1 > PBR wetness.
Row 37 goes first in any bake since it frees time. Proof: `gfx_fid5_*` (pass 275).

Older engine shortlist (pass 263, rows 1-27) follows unchanged.

## Engine shortlist (pass 263, 2026-12-09, head `c080c6695`): what to ship next

Diffs in `~/opentes3-work/gfx-diffs-combined/`. Every engine item has a page off flag, so all six below can share
**one engine bake** (fresh WGSL corpus, no peer rebuild) and be proved by off/on A/B pairs on that one bake, `HARNESS_LANES=1`.

**Ship next (engine, ranked; all apply on `c080c6695` alone and stacked in this order):**

| # | item (row) | player-visible gain | cost | the one proof run |
|---|---|---|---|---|
| 1 | rank1-all (1) | smoother frames everywhere, same picture | -5.6..-7.5 ms GL2, -4.5..-6.9 ms WebGPU | s989 + s990 `?glglue=check`, WebGPU `?wgfastbind=0` vs on |
| 2 | rank10-localmap (7) | no hitch when crossing a cell | -1..-3 ms on crossing frames | s992 `?mapdraw=4` vs 1, crop within 2/255 |
| 3 | t012 travel prefetch r2 (24) | strider/boat/Propylon/Recall arrivals land warm | 0 ms/frame; background bytes | s1612 vs `&pftravel=0` |
| 4 | ws12 water sky-only reflection (22) | nothing visible; cheaper coasts | -0.2..-1 ms on coasts, -7.5 MB | s989 coast A/B, sea stills equal |
| 5 | rank6-parity + rank6b-iw1 (4, 5) | vanilla interior fog, lamps, underwater range; no fake glint on indoor pools | ~0 ms | s1280 stills per `?x=0` flag; s990 exteriors = base |
| 6 | pe1 particle freeze off screen (26) | nothing visible; lower CPU in candle/torch interiors | CPU only, 0 GPU | s90 particles bucket vs `&pe1=0`; s1546, s1580 unchanged |

**Page-only (no wasm rebake; ships in the engine image with any build, can go alone):** rank2-all IG1/IG4 (row 2, the
iGPU boot-hang cap; **highest value of everything here for iGPU players**, proof = `[tier]` line, real iGPU laptop);
look 1288 lamp reach slider (row 12) and look 1237 splash (row 10), both opt-in.

**Refreshed in pass 264 (both ready, nothing run or baked):** rank7-hidpi-hu1 is now `rank7-hidpi-hu1-r2.diff`
(`e961934a9293`): its page hunk is rewritten on OT3-1698/1703, so HU1 is a 7th `nativeUi` argument to `omwRenderSize` (canvas
native up to the 5.5 MP ceiling, the 4 MP budget moves to the scene as `sceneBudget`) and boot, resize (incl. the
`omwWatchDpr` path) and the Options SSAA all go through it; no second copy of the formula. Six-argument calls and
`?nativeui=0` give exactly the OT3-1698 numbers. Engine hunks unchanged. sw2-pcf-cascade0 is now
`sw2-pcf-cascade0-r2.diff` (`1a65effbe7ec`; itself superseded by `-r3`, pass 279), rebased onto rank2-all (the TIER rows gain `shadowPcf` on rank2's table); it applies
**only after rank2-all**. Checks: both orders rank2/rank7-r2/sw2-r2 apply; the full 22-diff stack (r2s in place) applies
rc 0; `node --check` of every inline script ok; syn-hooks ok both ways on all 6 changed C++ files; canvasplan,
resizessaapage, dprwatchpage, gpu-class tests 13/13 on the stacked scratch copy. rank7 (row 6) can join the one bake as
item 7 (proof: s1285 1440x900 DPR 2 on/off). The old `rank7-hidpi-hu1.diff` and `sw2-pcf-cascade0.diff` are superseded.

**Defer:** rank5-tod (3, cosmetic, rides any later bake); sw1 lightning (23, needs a peer rebuild and a two-client
proof: own bake); K34 and K1 (8, 9, measure-first `[mem]` A/B on low); FL1 (1b, needs a builder/deps rebuild);
looks 1273, 1359, 1350, 1233, 1651 (opt-in, no demand; 1359/1233/1651 apply only stacked); 1672 (changes low's default,
ride with K34). **Drop:** TD2 (19, moves the sky away from vanilla); OT3-1178 aimed actor shadows (21, keep off).

**Stack check, pass 263** (scratch `git archive` copy, order: rows 1-9, looks 1237 1273 1288 1359 1350 1233 1651 1672,
ws12, sw1, t012-r2, sw2, pe1): everything applies except rank7 (stale) and sw2 (after rank2). Alone on head: all apply
except rank7, and the known stacked-only looks 1359, 1233, 1651.

---

## (archived) Pending maintainer decisions, OT3-1065 (one page, pass 215, 2026-12-04, head f2f47b525)

Replaces the scattered briefs (APPROVE-PATCHES.md, look-calls.md, SUMMARY-2026-12.md keep the detail). Diffs live in
`~/opentes3-work/gfx-diffs-combined/`; the 17-diff stack applies rc 0 on f2f47b525 (177/0/10, tsc 0, Lua 4389/0).
Every engine item has a page flag that turns it off with no rebuild. ms = est. per frame on the A750 (16.7 ms = 60 fps).
One engine bake (fresh WGSL) plus one peer build carries every "yes" below.

## Live since hotfix 13 (`541aa95e601e`, ~23:05 UTC 2026-12-09; pass 258)

No longer pending: Group C graphics batch, OT3-1110 HDR steps 2-4 (off by default), OT3-1185 first-person viewmodel
depth, OT3-1202/1220 blood, OT3-1538 fades/light, OT3-1649 WebGPU pipeline counters, OT3-1655 page memory watch,
OT3-1676 crossing timers. None of rows 1-24 below shipped in hotfix 13; all remain open.

**Queued for hotfix 14:** no graphics engine diff is applied yet; harness-only items (OT3-1683 stamp, s1602, waitFor
bound, boot stagger) ride with it. Engine candidates awaiting a yes: rows 1, 22, 23, 24.

## Shipped-vs-open audit (pass 267)

**Pass 267 audit (2026-12-09, head `9566236db`): shipped vs open.** Every INDEX top-10 rank and DECISIONS-PENDING row was checked against `git log OpenTES3` (ticket id) and `git grep` of its page flag. All hashes below predate hotfix 13 (engine `541aa95e601e`), so they are live.
- **Already live, only a proof run left** (list: `~/opentes3-work/gfx-proof-only.txt`): rank 3 / row 18 AA checks (`aaacef533` `686f6bdb5` `5337d9aed` `d120f037c`; s1068); rank 5 dark-to-light detectors OT3-1106/1105 (`f2116e11d` `a86687cce` `0a770f4b1`; s1280 runs A-D); rank 9 actor-draw counter OT3-1108 (`67bed471d`) and stable light cut OT3-1071/1049 (`980a6a6b0`; s990 `MEASURE_LOOK_TICKETS=1108`); rank 4 sizing switch `?norefr=1` (play/index.html since `1c315f56f`; s994 `S994_QUERY=norefr=1` vs empty); rank 10 CM1 switch `?complevel` OT3-917 (`4301e40ad`; s990 `MEASURE_LOOK_TICKETS=955`, variant `high-complevel1`: the plan files it under OT3-955, a filter of 917 selects nothing); textures OT3-1070 mips (s1281 `S1281_PASSES=0,1`, pass 266). Env and verdict bars per run: `~/opentes3-work/gfx-proof-verdicts.md` + `gfx-proof-env.sh` (pass 268).
- **Already live, nothing to run:** rank 6 dither OT3-1104 (`2167297cd`) and OT3-1110 HDR steps (`6ee20c692`, `1bd7910d8`, off by default).
- **Partly on OpenTES3, not the diff:** rank 2 has OT3-1499's hang memory (`712d070bf`) and OT3-1500's WGSL rebake guard (`a0fb5f0a1`), but the IG1/IG4 cap (`?igpucap`) is not in the code: row 2 stays open. Row 23 has its proof scenario s1611 (`b1da83bb4`) and row 24 its s1612 with `pftravel` (on OpenTES3), but neither engine diff: both stay open. Row 20 OT3-1450's three commits (`7bf333b50` `cfb4e2da0` `cd39fe748`) are the pair-keep/query plumbing, not option (b): open. OT3-1269/1188 are only named in `d3330b62e` as left out: row 4 stays open.
- **Confirmed open (no flag in the code):** rank 1 (`glglue`, the six rank1 flags; `wgfastbind`/`lightsets` appear only as harness query strings), rows 3-9, 10-17, 21, 22 (`ws12`), 25, 26 (`pe1`), 27 (`tx1`/`texMb`), rank 4's port itself (OT3-1529), rank 7, rank 8 (`nativeui`), rank 10's LM1/PL1/OT3-1530 S bundle.

Row 18 is the only row whose code is all on OpenTES3 (live); its one open item is the s1068 run. No other row 1-27 is applied.

## Status per row (pass 250, 2026-12-09, head `5670a9cc4`; passes 244-250)

`git apply --check` on `5670a9cc4` (diffs in `~/opentes3-work/gfx-diffs-combined/`, sha256 prefix in brackets). The whole
17-diff stack (rows 1-9, then looks 1237, 1273, 1288, 1359, 1350, 1233, 1651, 1672) applies rc 0 in that order on a
`git archive` copy. Nothing below is applied or baked.

| row | status |
|---|---|
| 1 rank1-all | **ready, diff applies on head `5670a9cc4`** (`fb4978c9dfe0`; syn-hooks 18/18 at pass 245; labels audited pass 247; proof plan `hotfix14-rank1-proof-plan.md`, pass 246). Needs an engine rebake. FL1 (OT3-1505) is NOT in it. |
| 1b FL1 (OT3-1505, ICO flush) | **needs a builder rebuild**: OSG hunk `fl1-osg.diff` (`8eabff04dcaa`, pass 248) applies to `deps/src/osg`, not the repo; build-deps.sh osg, `openmw-builder64:1` rebuild, then engine rebake. Measure-first after that (s989 OFF/ON). |
| 2 rank2-all | **pass 280: `rank2-all-r2.diff` (`2ba3f234198f`) applies on head `de82ac33b`**; the original's `omwGpuClass` hunk failed after OT3-1734. r2 also caps god rays on an iGPU and sets `ssao:false`/`hdr:false` guards (HDR tier default reads it; SSAO's hotfix-15 default must). gpu-class + renderer-select 29/0 (1 skip), node --check ok; sw2-r3 applies on it unchanged (no r4). Page/server only, no C++ rebake for IG1/IG4. **Ship WITH hotfix 15**: its look defaults raise iGPU cost. |
| 3 rank5-tod | ready, applies on head (`5b0bc87e9645`); engine rebake. |
| 4 rank6-parity | ready, applies on head (`31d558cb5302`); engine rebake (fresh WGSL). |
| 5 rank6b-iw1 | ready, applies on head (`970d9d86fdb8`); engine rebake. |
| 6 rank7-hidpi-hu1 | pass 264: `rank7-hidpi-hu1-r2.diff` (`e961934a9293`), rebuilt on `omwRenderSize`; applies on head alone and stacked. |
| 7 rank10-localmap | ready, applies on head (`619d76301618`); engine rebake. |
| 8 K34 | ready, applies on head (`ebd062822b6c`); **measure-first** (`[mem]` A/B after 10 min on `?tier=low`). |
| 9 K1 | ready, applies on head (`06294f3863cd`); **measure-first** (low-tier `[mem]` A/B). |
| 10, 11, 12, 14, 17 looks 1237/1273/1288/1350/1672 | ready, each applies on head alone. |
| 13 look 1359 | ready, **stacked on 1273** (applies after it, not alone). |
| 15, 16 looks 1233/1651 | ready, **stacked**: apply only after rows 1-9 and the looks before them in the order above (fail alone on water.hpp / game.hpp). |
| 18 OT3-1283 | **landed, no decision left to act on**: AA1-AA4 are on OpenTES3 (`aaacef533` OT3-1283 at 4%, `686f6bdb5` OT3-1289, `5337d9aed` OT3-1295, `d120f037c` OT3-1300); edgeaa.test.ts 21/0/1 skip on head (pass 250). The old `rank3-aa-checks.pre*.diff` are superseded. Unproven until the next s1068 run (1 lane). |
| 19 TD2 | no diff (recommend no). |
| 20 OT3-1450 | harness diff, no bake; choice (b). |
| 21 OT3-1178 | no diff; measure-first via s1280 `?noshadow=1`. |
| 25 shadows SH2 | pass 279: `sw2-pcf-cascade0-r3.diff` (`77f4be930cfa`), on top of rank2-all, **adds 0 WebGPU permutations** (`shadowPcfTaps`/`shadowMapTexel` are frame-block uniforms, not defines; corpus key list byte-identical, 195 keys / 533 sources before and after); replaces r2 (`1a65effbe7ec`, pass 264) and the pass 260 original; **lands only after rank 2 / IG1 (shadows SH1, the iGPU cap)**. Engine rebake; no corpus expansion needed. |

| # | decision | what the player sees | cost / benefit | risk | recommend | proof after a yes |
|---|---|---|---|---|---|---|
| 1 | `rank1-all` (OT3-1503/1514/1513/1506/1502/1510) | smoother frames, same picture | -5.6..-7.5 ms GL2, -4.5..-6.9 ms WebGPU | glue bugs; 6 off flags | **yes** | s989/s990 `?glglue=check`, WebGPU parity `?wgfastbind=0` vs on, s1285 `?lightsets=0` |
| 2 | `rank2-all-r2` (OT3-1499/1500, pass 280) | iGPU laptops stop hanging on boot, and hotfix 15's look defaults do not land on them | 0 on dGPU; iGPU: shadows 2048, vd 12288, no god rays (saves est. 0.8-1.2 ms on high), no SSAO/HDR by default (explicit `?godrays=1`/`?ssao=1`/`?hdr=1` still win) | adapter misdetect; `?igpucap=0` | **yes, ship with hotfix 15** (landed `3cf6baf4a`) | `[tier]` line `gpu=dgpu`, no `cap=`; real proof on an iGPU laptop |
| 3 | `rank5-tod` (OT3-1515 TD1+TD3) | dawn/dusk ease, sun disc fades on a curve | 0 ms | `?todease=0` | **yes** | s990 time-lapse: equal at key hours, differ only between |
| 4 | `rank6-parity` (OT3-1194/1326/1269/1171/1188/1312) | vanilla interior fog, underwater range, lamps, self-lit FX | ~0 ms | look shift; 7 flags | **yes** (also unblocks OT3-1110 interiors) | stills `?x=0` vs default per item; exteriors all-off = base bake |
| 5 | `rank6b-iw1` (OT3-1517) | indoor pools: no fake sun glint, 4 lamps reflected | <0.1 ms in pool views | `?iwglint=0` | **yes** | s990 exteriors = base; pool pair, torch over pool |
| 6 | `rank7-hidpi-hu1` (OT3-1521) | sharp HUD/text on HiDPI | <0.1 ms A750, ~0.2 ms iGPU, +5 MB | `?nativeui=0` | **yes** | s1285 1440x900 DPR 2 on/off; s989 p50 within +0.1 ms |
| 7 | `rank10-localmap` (OT3-1526) | same minimap, no crossing hitch | -1..-3 ms on crossing frames | black segment; `?mapdraw=4` | **yes** | s992 draws/segments 1.0 vs 4.0, crop within 2/255 |
| 8 | K34 `K34-lowtier-caches` (OT3-1654), low only | less memory late in a session | up to ~80 MB JS + 25-60 MB GPU | composite 256 = softer far land on low | **yes, keep 256** | `?tier=low` vs `&lowcache=0` `[mem]` after 10 min + far-land still |
| 9 | K1 `K1-unref-image` (OT3-1653), GL2 low only | nothing visible | frees decoded image copies after upload: 80-200 MB wasm with S3TC (memory-budget.md) | re-upload/context-loss paths need no CPU copy; only file-backed non-DYNAMIC textures; WebGPU build always keeps copies; `?unrefimg=0` | **yes** | low-tier `[mem]` A/B, s989 no black textures |
| 10 | look 1237 splash | water splashes | ~0 ms, page only | `?splash=1` opt-in | yes | s1011 on/off |
| 11 | look 1273 shadow choice | shadow quality in options | 0 while hidden, bake | opt-in | yes | s1280 per choice |
| 12 | look 1288 lamp reach | lamp radius slider | page only, 1.75x default kept | opt-in | yes | s1280 Balmora night |
| 13 | look 1359 underwater wobble | wavy view under water | ~0.05 ms submerged, needs 1273 | opt-in | yes | U-series dives |
| 14 | look 1350 Dwemer steam | steam in ruins | <0.1 ms, bake | opt-in | yes | s1280 ruin stills |
| 15 | look 1233 ground blood | blood decals | 24 quads, 1 draw | opt-in | yes | s1280 combat on/off |
| 16 | look 1651 blizzard wrap | snow follows you | 0 ms | opt-in | yes | s1280 Moesring blizzard walk |
| 17 | look 1672 interior shadows off on low | low tier interiors shadowless (vanilla) | -0.2..-0.4 ms per interior frame | **changes low's default**; `?indoorshadow=1` | **yes** | batch item 33 `&tier=low` |
| 18 | OT3-1283 AA judge threshold | nothing (harness) | landed as 4%-alone (aaacef533) | stricter bar may flake | **keep 4% alone** | `EDGEAA_GATE=1 SCENARIOS=s1068`, 1 lane, no retry |
| 19 | TD2 linear-light sky mix (OT3-1515) | slightly different dawn/dusk hues | 0 ms, no diff written | moves the look away from OpenMW's (and very likely vanilla's) blend | **no** (OpenMW lerps the 8-bit sRGB keys, `weather.cpp:38-46`. Vanilla's own blend cannot be proven offline: no disassembly, no upstream history, no vanilla screenshot in the repo. Strong inference it was gamma-space too: Morrowind is a DirectX 8 fixed-function engine and DX8 has no sRGB texture or framebuffer support, so the ini's byte colours went to D3D lights and fog as-is. Pass 217) | if ever wanted: s990 stills at 5:30/6:30/19:30 with `?todlinear=0/1` beside a retail-PC screenshot taken at the same hour and weather (none exists yet; the knob is spec only) |
| 20 | OT3-1450 pair sky band | nothing (WebGL2/WebGPU pair bar) | removes wall-clock sky drift false fails | (a) hides sky bugs | **(b) report sky and ground apart** | s1010-s1013 pairs; `renderer-pair-sky-band-decision.md` |
| 21 | OT3-1178 mid/high interior actor shadows | off (vanilla) or aimed from the dominant lamp | off: mid -0.5..-1.1, high -0.5..-1.2 ms A750 (-1.5..-3 iGPU) per interior frame; aim needs code | aim = new code + look | **off** (my call: vanilla look, aim = new code; the note leaves mid/high open) | s1280 balmora-mages, vivec-waistworks `?noshadow=1` vs default |
| 22 | OT3-1692 water sky-only reflection (WS1+WS2) | nothing (exterior reflection at detail 0 is sky only) | est. 0.2-1 ms GPU on coasts, reflection 8 MB -> 0.5 MB mid/high; draft `ws12-water.diff` (6d77af053f52, water.cpp/.hpp + permutations.mjs, web-only), applies on 9e16769cc, syn.sh rc 0 both ways | WebGPU must regen WGSL with the new sky-only water permutations or the renderers diverge | **yes** (no look change, every tier; engine rebake, no peer rebuild) | s989 same-bake A/B on coast views (Seyda Neen dock, Vivec canal) at noon/dusk/cloud, `HARNESS_LANES=1`: sea stills diff, frame ms p50/p95 not worse |
| 23 | OT3-1693 LT1 shared lightning | friends in one storm see the same strikes (flash, thunder, distance) at the same moment | nil (one hash per 0.25 s); vanilla strike rate and flash curve kept | clock-sync error may split a strike across a bucket edge; engine rebake + peer rebuild | **yes** | draft `sw1-lightning.diff` (30aca1dda1ab: 8023e3058637 plus the `[sky] sw1 strike bucket= dist= region=` Info line s1611 reads; weather.cpp/.hpp, `git apply --check` clean on 476509f45); proof: **s1611-shared-lightning.mjs** (written, unrun; s1605 was taken): two clients in Seyda Neen, `weather:5` Thunderstorm on both, 45 s settle, 60 s of strike lines, every strike matched +/-1 bucket with the same distance, 1..12/min each, no strike line at all = FAIL 'SW1 not in this build'; plan test server/test/s1611plan.test.ts; 1 lane |
| 24 | OT3-1697 travel prefetch (T0+T1+T2) | strider/boat/guide/Propylon trips and Recall/Intervention land warm; a `[cell] load to= ms=` line per transition | 0 ms per frame; background bandwidth on window open (5-8 destinations x ~10-40 MB cold, yielding to game reads) | bytes a player who closes the window never uses; tier low may want rows' landing cells only | **yes** (no look change; engine rebake, no peer rebuild; `?pftravel=0` off switch) | draft **`t012-travel-prefetch-r2.diff`** (0ccabf15ce25, pass 258: also counts a carried scroll or Cast When Used item with Recall/Divine/Almsivi, constant-effect and on-strike skipped; `git apply --check` clean on aafb2eada, syn-hooks ok both ways on worldimp/scene/travelwindow and worldimp with -D__EMSCRIPTEN__, reverted) superseding `t012-travel-prefetch.diff` (15c2667a79cc: scene.cpp/.hpp, worldimp.cpp/.hpp, mwbase/world.hpp, travelwindow.cpp, play/index.html; `git apply --check` clean on b3c28dcea; host g++ ok with/without OMW_TEST_HOOKS and with -D__EMSCRIPTEN__ via an EM_ASM stub); proof: **s1612-travel-prefetch-strider.mjs** (written, unrun): fresh client in Seyda Neen, Travel window held 20 s, strider trip, zero unnamed slow reads and `[cell] load` ms under 15 s; `&pftravel=0` pass logged as the before; plan test server/test/s1612plan.test.ts; 1 lane |
| 25 | shadows SH2: 4-tap PCF on cascade 0, mid/high (`shadows-tier-state-and-cheap-wins.md`) | softer, non-stair-stepped shadow edges inside 11 m (mid) / 14.6 m (high); far cascade and low unchanged | est. 0.2-0.4 ms at 1080p mid dGPU (3 extra compares per near shadowed pixel); no memory | must land **after rank 2 / IG1** (else iGPU high pays 4 taps on 4096 maps, the machines that hung); WebGPU reads the taps and texel from the frame block (r3), so the corpus gains no permutation and no surface can miss; look change (small) | **yes, after IG1** (engine rebake, no peer rebuild; `?shadowpcf=0` off switch, `?shadowpcf=4` forces on) | draft `~/opentes3-work/gfx-diffs-combined/sw2-pcf-cascade0-r3.diff` (77f4be930cfa, pass 279, on top of rank2-all; 7 files +63/-3: `[Shadows] pcf taps` setting 1|4; shadow.cpp puts uniforms `shadowPcfTaps` (4|1) and `shadowMapTexel` (1 / map resolution) on the shadowed scene, the fake-map stateset sets 1; both appended to wgsl-prep.mjs FRAME_BLOCK (500 -> 508 bytes, still one 512-byte block); shadows_fragment.glsl branches `if (shadowPcfTaps > 3.5)` under the existing `@shadow_texture_unit_index == 0`; `omw_shadow_layer_pcf4` in wg_shadows.cpp; page `TIER.shadowPcf` low 1 / mid 4 / high 4. **Adds 0 WebGPU permutations**: permutations.mjs untouched, the expanded corpus key list byte-identical (195 keys, 533 sources, sha256 418a168f6c47 on rank2 and on r3). `git apply --check` clean on rank2-all; syn-hooks ok both ways on shadow.cpp, shadows.hpp, wg_shadows.cpp; `node --check` ok; GLSL not compiled. Note: rank2-all itself needs a refresh, one page hunk no longer applies on e9037927d after OT3-1734); proof: **s993** (no swimming: turn/walk/stand readings not worse than `&shadowpcf=0` on the same bake) and **s1280** (near-edge softness in the 0-14 m band, GL2 and WebGPU stills match), `HARNESS_LANES=1` |
| 26 | particles PE1: freeze ambient systems off screen (OT3-1720, `particles-emitter-lod-draw-cost-mp.md`) | no visible change: fire, smoke, steam and dust behind the camera stop simulating and refill on return | CPU saved: simulate + sort + upload for every off-screen ambient system (typically half or more indoors); 0 GPU, 0 memory | a returning flame shows a pre-aged refill (modifiers are not stepped); WebGPU depends on the OSG cull firing the callback | **yes** (engine rebake, no peer rebuild; `?pe1=0` off switch) | draft `pe1-freeze-offscreen.diff` (a3cb2a73242d; `git apply --check` passes on 90b65b952, syn-hooks ok both ways); proof: **s90** effects/particles bucket + update ms in a candle-heavy interior compared with `&pe1=0`, **s1546** and **s1580** unchanged, s1280 look check on GL2 and WebGPU, `HARNESS_LANES=1` |
| 27 | textures TX1: texture-bytes counter (OT3-1724, `textures-web-formats-replacers-roadmap.md` rank 2) | no visible change; `[telemetry]` gains `texMb= texN= texLoadMb=` (image-cache decoded bytes, walked every 2 s) | one cache walk per 2 s (a few thousand entries), 0 GPU, 0 memory | none known; with K1 (unref image) the bytes still count by size | **yes** (engine rebake; `?tx1=0` drops the fields) | draft `tx1-texture-bytes.diff` (4e2e677f2cf8, 4 files +99); `git apply --check` on 74f5c346a ok; syn-hooks ok both ways + `-D__EMSCRIPTEN__`; node --check ok; `textelemetry.test.ts` 3 pass/1 skip. Proof: s1280 Vivec canton + Ghostgate at noon, 1 lane: `texMb` on every line, memory delta vs previous bake within noise. Mips (rank 1) need no diff: OT3-1070 is live; proof is s1281 (`?mipgen=0` vs `1`, armour at range: shimmer gone), 1 lane |
| 28 | god rays (OT3-1115, high) + aerial haze (OT3-1186, mid/high) ON BY DEFAULT (pass 269) | high: half-res screen-space god rays into the sun plus height-aware haze; mid: haze only; low unchanged | est. haze 0.05-0.1 ms, god rays 0.3-0.6 ms Arc / 0.8-1.2 ms iGPU at 1080p; budget high +2.0/+3.0 ms p50/p95, mid +1.0/+1.5 | iGPU high near the budget; must hold on WebGPU too (now the live default renderer); look change | **decided: yes (maintainer 2026-12-09)**. Ships in hotfix 15: `VOLFOG_TIER_DEFAULTS = true` committed by the coordinator; high gets god rays + haze, mid haze, low neither. Post-ship watch: [telemetry] `fps`, `worstFrameMs`, `frameMs` split by `tier=` and `renderer=` (WebGPU has no `gpuMs`; compare high-tier WebGPU vs WebGL2 rows before/after hotfix 15, bar = row budget +2.0/+3.0 ms p50/p95 high, +1.0/+1.5 mid); harness `gfx_godrays_s989_high_{off,on}_wg` vs the WebGL2 pair, s988 webgpu boot, s992 walk; no telemetry field names the effects yet (candidate `fx=`, `webgpu-default-risks.md`) | flips: `play/index.html` `VOLFOG_TIER_DEFAULTS = false` -> `true` (draft `~/opentes3-work/gfx-diffs-combined/ship-godrays-webgpu.diff`, 1ef04570f377, `git apply --check` ok on 9928589da; engine rebake, no peer rebuild). Proof: `gfx_godrays_s989_{high,mid}_{off,on}` (WebGL2) + `gfx_godrays_s989_high_{off,on}_wg` (WebGPU) + `gfx_godrays_s990` (stills OT3-1186 ash/dusk/dawn, OT3-1115 hill-sun), 1 lane, no retry, bar in `~/opentes3-work/gfx-proof-verdicts.md`. Instant rollback: per player `?godrays=0&volfog=0`; globally `VOLFOG_TIER_DEFAULTS = false` + engine rebake + deploy |
| 29 | WebGPU default renderer: **LIVE, not pending** (2026-12-09 23:3x UTC, maintainer) | WebGPU on every browser family that has it, WebGL2 on any failure | config only: live `[renderer] webgpu="default"`, `webgpuFor` = all six families via GET /worlds (overrides the baked page policy) | parity regressions show only in monitoring | **decided: yes (maintainer 2026-12-09)**, live since 2026-12-09 by config; fallback proven by s1613 (not yet run). Pass 271 recommends dropping `firefox` from `webgpuFor` (`webgpu-default-risks.md`) | backup `config.toml.bak-webgpu-all`; rollback: restore `webgpuFor` (or `opt-in`) and restart opentes3-mp, or drop a `webgpu-off` file (live kill switch). Post-ship monitoring: `gfx_webgpu_parity` (s1000/1001/1002/1010/1011/1012/1013, both), `gfx_webgpu_walk` (s992 parity gate), `gfx_webgpu_boot` (s988 webgpu), `gfx_webgpu_ab` (s989); fallback: s1613 (`gfx_webgpu_fallback`) + unit `renderer-select`/`renderer-rollout`; watch `rFallback`/`gpuLost`/`gpuErr` per family and `adapterDesc` |
| 30 | real water (OT3-1306/1315/1147/1356) ON BY DEFAULT, mid/high | caustics, water colour by depth and place, shore foam; low unchanged (colour 1) | only on water views; est. <0.5 ms high | look change; WGSL permutations must exist for WebGPU | **decided: yes (maintainer 2026-12-09)**, ships hotfix 15: `REALWATER_TIER_DEFAULTS = true` (coordinator). Off per player `?caustics=0&uwcolor=0&foam=0`; global rollback flag false + engine rebake + deploy | cut 4th on high, 3rd on mid. Proof and cut order: `~/opentes3-work/gfx-proof-verdicts.md` (pass 272), runs `gfx_look3_*` in `gfx-proof-env.sh`: s989 combined off/on (god rays + haze + water + HDR + SSAO) per tier on WebGL2 AND WebGPU, bar `perf-budget.md` high +2.0/+3.0 ms p50/p95, mid +1.0/+1.5; s990 `MEASURE_LOOK_TICKETS=1306,1335,1110,1192`, 1 lane, no retry. Cut order if over: high SSAO > HDR > god rays > water; mid SSAO > HDR > water > haze |
| 31 | HDR: float scene + filmic tone map + eye adaptation (OT3-1110) ON BY DEFAULT, mid/high, discrete GPUs only | wider dynamic range, filmic shoulder, eyes adapt in/out of interiors | est. 0.2-0.5 ms + 8 MB at 1080p | iGPU excluded by `omwHdrTierDefault`; the flag must also be gated off on low; night crush/blowout is a look risk | **decided: yes (maintainer 2026-12-09)**, ships hotfix 15: `OMW_HDR_TIER_DEFAULTS = true` (coordinator). Off per player `?hdr=0` (or `?adapt=0`/`?filmic=0`); global rollback flag false + rebake + deploy | cut 2nd on both tiers (adaptation + float first, filmic last). Proof and cut order: `~/opentes3-work/gfx-proof-verdicts.md` (pass 272), runs `gfx_look3_*` in `gfx-proof-env.sh`: s989 combined off/on (god rays + haze + water + HDR + SSAO) per tier on WebGL2 AND WebGPU, bar `perf-budget.md` high +2.0/+3.0 ms p50/p95, mid +1.0/+1.5; s990 `MEASURE_LOOK_TICKETS=1306,1335,1110,1192`, 1 lane, no retry. Cut order if over: high SSAO > HDR > god rays > water; mid SSAO > HDR > water > haze |
| 32 | SSAO (OT3-1192/OT3-1133) ON BY DEFAULT, mid/high | contact darkening in corners and under objects; low none | est. 0.6-1.5 ms Arc, full screen every frame | the largest cost of the set; depth-only on WebGL2 (halos); `?ssao=0` must be honoured after the flip (today only `1|force` parsed) | **decided: yes (maintainer 2026-12-09)**, ships hotfix 15 (coordinator flips the chain default). Off per player `?ssao=0`; global rollback: default back off + rebake + deploy | cut 1st on both tiers. Proof and cut order: `~/opentes3-work/gfx-proof-verdicts.md` (pass 272), runs `gfx_look3_*` in `gfx-proof-env.sh`: s989 combined off/on (god rays + haze + water + HDR + SSAO) per tier on WebGL2 AND WebGPU, bar `perf-budget.md` high +2.0/+3.0 ms p50/p95, mid +1.0/+1.5; s990 `MEASURE_LOOK_TICKETS=1306,1335,1110,1192`, 1 lane, no retry. Cut order if over: high SSAO > HDR > god rays > water; mid SSAO > HDR > water > haze |
| 33 | PBR-lite materials (OT3-1199/1181/1208) ON BY DEFAULT, mid/high | GGX + Schlick highlights by material class, specular AA, wet surfaces in rain, glass light-through; high adds ambient specular | est. +1.0 ms mid / +2.0 ms high (unmeasured); memory ~0 | **depends on the materials.yaml main-thread warm fix** (coordinator landing now; without it the first loader-thread caller spins/deadlocks the main thread on `call_once`); look change on every surface | flip: `var PBR_TIER_DEFAULTS = false;` -> `true` (play/index.html:3643; TIER.pbr already mid 1 / high 1, pbrAmbient high only). Page-only once the warm fix is baked. Off per player `?pbr=0` (parts `?wet=0 ?glass=0 ?pbrambient=0`); rollback: flag false + rebake + deploy | Proof functions `gfx_fid5_*` in `~/opentes3-work/gfx-proof-env.sh` (pass 275): base leg = the hotfix-15 five all ON, so the cost is the increment on top of what ships; 1 lane, no retry; bar = `perf-budget.md` mid +1.0/+1.5, high +2.0/+3.0 ms p50/p95 for the WHOLE look set, so the hotfix-15 measurement fixes what is left: `gfx_fid5_boot` (s1602 `pbr=1&gennormals=2`, must reach a frame), `gfx_fid5_off`/`gfx_fid5_pbr` mid+high WebGL2 and `wg`, `gfx_fid5_s990`(+`_wg`) tickets 1199,1157,1208. Cut: pbrAmbient on high first, then wetness, then whole row off on mid |
| 34 | Generated normal + gloss maps for vanilla textures (OT3-1157) ON BY DEFAULT, mid (level 1) / high (level 2) | flat vanilla walls, rock and wood gain relief and per-texel gloss under lamps and sun | ~0 ms/frame (made in idle frames, genFrameMs 20/18); GPU memory +48 MB mid / +96 MB high (genBudget) | **same warm-fix dependency** (generatedmaps.cpp:157/249 are `sharedMaterials` callers); memory on 8 GB machines; best paired with row 33 (gloss feeds the PBR highlight) | flip: in `__genNormals` (play/index.html:3632) `return 0;` -> `return TIER.genNormals;` (low stays 0). Off per player `?gennormals=0` / `?genmaps=0`; rollback: line back + rebake + deploy | Proof functions `gfx_fid5_*` in `~/opentes3-work/gfx-proof-env.sh` (pass 275): base leg = the hotfix-15 five all ON, so the cost is the increment on top of what ships; 1 lane, no retry; bar = `perf-budget.md` mid +1.0/+1.5, high +2.0/+3.0 ms p50/p95 for the WHOLE look set, so the hotfix-15 measurement fixes what is left: `gfx_fid5_pbr` vs `gfx_fid5_pbrgen` (increment), `[mem]` peak in the same runs must stay under the tier's watch line; boot = `gfx_fid5_boot`. Cut: high level 2 -> 1 (halves memory), then off on mid |
| 35 | Bloom on the HDR scene, mid/high | bright sky, sun, lava, magic and lamp flames bloom softly instead of clipping | est. +0.3 ms mid / +0.6 ms high (half-res chain, rgba16f); +~4 MB at 1080p | **needs HDR (row 31) on**: without the float scene it glares on bright sky; ride `omwHdrTierDefault` (discrete GPUs only) | flip (page, small diff): add `bloom` to TIER (low false, mid true, high true) and in the default-chain builder (play/index.html ~4052) `if (TIER.bloom && __hdrOn) chain.push('bloomlinear');` before `chain.push('adjustments')`, plus `?bloom=0\|1`. No engine change (`bloomlinear.omwfx` already built, 16f). Off per player `?bloom=0`; rollback: TIER column false + rebake + deploy | Proof functions `gfx_fid5_*` in `~/opentes3-work/gfx-proof-env.sh` (pass 275): base leg = the hotfix-15 five all ON, so the cost is the increment on top of what ships; 1 lane, no retry; bar = `perf-budget.md` mid +1.0/+1.5, high +2.0/+3.0 ms p50/p95 for the WHOLE look set, so the hotfix-15 measurement fixes what is left: `gfx_fid5_bloom_off`/`_on` mid+high, WebGL2 and `wg`; stills of noon sky + Ghostgate lava must show no full-screen veil. Cut: mid first, then high |
| 36 | High view distance 16384 -> 24576 (with distant statics; fog 24576 approved 2026-11-30) | farther coastlines, Red Mountain and towns on the horizon on high | CPU draw calls +15-30% far-shore (s994), est. +1-2 ms high; memory +100-200 MB; mid/low unchanged | WebGPU far-shore frame (perf-webgpu-s994-far-shore-frame.md); paging hitches on crossings; the largest CPU cost in the set | flip: TIER high `vd: '16384'` -> `vd: '24576'` (play/index.html:3619), keep `minSize '0.005'`. Off per player `?vd=16384`; rollback: number back + rebake + deploy | `gfx_fid5_vd_off`/`_on` (s994 far shore, 1 lane) on WebGL2 and WebGPU, plus s992 crossing-frame p95 unchanged. Cut: **first** of the five if over (20480 as a middle step) |
| 37 | Water sky-only reflection RTT (OT3-1692, = row 22), then an SSR spike | none now (cheaper coasts, -7.5 MB); SSR later: real reflections of shore and buildings on high | sky-only -0.2..-1 ms on coasts; SSR est. +1.0-1.5 ms high only (not built) | sky-only: none visible; SSR: edge streaks at screen borders, WebGPU parity, an L-sized engine pass | flip: apply `~/opentes3-work/gfx-diffs-combined/ws12*.diff` (row 22; engine, rides any bake, frees budget for rows 33-36). SSR = its own ticket after a spike, not a yes today. Rollback: ws12's page flag | row 22's s989 coast A/B (sea stills equal). Cut: n/a for sky-only (it saves time); SSR is the first thing cut from any future high set |
| 38 | OT3-1736 actor skin C1: wrap + rim on NPC skin parts and flesh creatures, mid/high (`characters-up-close.md`) | faces, arms and bare legs in dim interiors get a soft warm fill past the terminator and a faint grazing rim, so they stop reading as grey clay; armour, clothing, hair, statics, skeletons and Dwemer metal unchanged; low unchanged | est. +0.05 ms (A750) / +0.2 ms (iGPU) at 1080p on mid/high (uniform branch, ~10 ALU per skin pixel); 0 memory; **adds 0 WebGPU permutations** (r2: a uniform branch on `skinAmount`, no define) | look change (small); the wrap is approximated on the summed light (doLighting returns a sum, so no true per-light wrap); WebGPU reads `skinAmount` from the draw's material block like any per-node uniform; GLSL not compiled yet | **yes, mid/high** (engine rebake, no peer rebuild; `?skin=0` off, `?skin=1` forces it on low) | flip: apply `~/opentes3-work/gfx-diffs-combined/skin1-wrap-rim-r2.diff` (a1a289207500, pass 279, replaces 6fed9714a877; 8 files +74/-7: `[Shaders] actor skin` gates `MWRender::setSkinAmount` only (off = `skinAmount` 0 on every draw), uniform `skinAmount` (root 0, NpcAnimation head + MT_Skin race parts 1, CreatureAnimation red-blood 0.6), objects.frag branch `if (skinAmount > 0.0)` under `PER_PIXEL_LIGHTING`, page TIER.skin + `?skin=`; no `actorSkin` define, permutations.mjs untouched). **Adds 0 WebGPU permutations**: expanded corpus key list byte-identical to head (195 keys, 533 sources). `git apply --check` clean on e9037927d, syn-hooks ok both ways, node --check ok. Proof: **s1280** interior face close-ups (Census office, Balmora Eight Plates) on WebGL2 and WebGPU, `&skin=0` vs on: stills differ only on actors, GL2 and WebGPU match; **s989** mid+high on both renderers, bar +0.2 ms p50 / +0.3 p95; `HARNESS_LANES=1`, no retry. Rollback: `?skin=0` per player; TIER.skin false + rebake + deploy |

**How every proof below runs (pass 236, from `3915c325a`/CLAUDE.md Sweeps):** proofs on GPU images use
`HARNESS_LANES=1` (two lanes on the Arc hung a hotfix 13 boot 9+ min, `hotfix13-boot-hang.md`); 2 lanes only with
`HARNESS_BOOT_STAGGER` on, and that is unmeasured, so not proof evidence. A boot that blocks the main thread now fails
in deadline + 15 s with "main thread is blocked" (`dc9fd7522`); bisect a one-lane boot hang with s1602 and the item's
off flag as `BISECT_QUERY`. The A/B pairs below (flag off vs on) run in that one lane, one after the other.

Order for one sitting: 1-9 (one yes/no), 17, 21, 18-20, then the opt-in looks 10-16. Sources: `APPROVE-PATCHES.md`,
`look-calls.md`, `perf-indoor-shadows.md`, `renderer-pair-sky-band-decision.md`, `memory-budget.md`.

Verified pass 216: #20 (b) = the written diff (default `whole`, bands reported, no verdict change; renderer-pair-sky-band-decision.md
"The options"); #9 vs memory-budget.md K1 row + `K1-unref-image.diff` (`#ifdef OMW_WEBGPU` keeps copies, fileBacked filter);
#19 vs sky-time-of-day-colour-curves.md + weather.cpp lerp (claim was "vanilla", it is OpenMW's lerp; original engine not checked);
#21 ms vs perf-indoor-shadows.md table (was one merged range); #21 reasoning: the note recommends off on low only.

## Round 4 rows (pass 296, [`round4-candidates.md`](round4-candidates.md))

| # | item | what players see | cost | risk | ask |
|---|---|---|---|---|---|
| 45 | Round 4 K: procedural groundcover from the player's own vanilla flora meshes, placed by terrain texture per region (replaces row 44's content question) | grass and ferns in Ascadian Isles, West Gash, Bitter Coast, Grazelands on mid/high | est. +0.5-1.0 mid / +1-2 ms high, +20-60 MB; **0 WebGPU keys** (groundcover in corpus) | heavy vanilla flora meshes; must exclude towns/roads; licence clean (nothing shipped) | yes to a spike (C++ generator, measure s989), no default |
| 46 | Round 4 N: sun contact shadows post entry (`contactsh.omwfx`), mid/high | feet, rocks and faces sit on the ground at noon | +0.3 mid / +0.5 ms high; 0 keys | halo at depth edges; fixed darkening fraction | **decided yes (maintainer 2026-12-10), ships in hotfix 16**: `~/opentes3-work/gfx-diffs-combined/r4-46-contactshadows.diff` (pass 297; internal technique `contact.omwfx` before adjustments, `[Post Processing] web contact shadows`, mid/high, not on a capped iGPU, `?contact=0`, `[fx] off contact`; chain string unchanged; 0 scene keys) |
| 47 | Round 4 M: indoor light shafts (existing godrays interior branch) on mid interiors, threshold tuning | window shafts in daytime interiors on mid | +0.4-0.6 ms mid indoors; 0 keys | blown glass windows (Mournhold) | **decided yes (maintainer 2026-12-10); pass 324 asks to take it back, see the top of this page. Do not build**: `~/opentes3-work/gfx-diffs-combined/r4-47-shafts-mid.diff` (pass 297; internal `shafts.omwfx`, 16 taps, pane clamp + glass wash guard for Mournhold, mid only and never beside godrays, `[Post Processing] web interior shafts`, `?shafts=0`, `[fx] off shafts`; 0 scene keys) |
| 48 | Round 4 O: night glow = bloom (row 35) on emissive flames; flicker strength stays vanilla unless asked; halo sprites only if bloom is not enough | lamps and torches glow at night | row 35's cost; sprites +0.1-0.15 ms and +1 key | sprites through walls | ride row 35; flicker multiplier is a look call |
| 49 | Round 4 L: water SSR on high with sky-only RTT fallback (after row 22 is live) | shore and buildings reflect in water | +1.0-1.5 ms high | edge streaks, parity | later; measure after row 22 |
| 50 | Round 5 P0: lamp ambient wrap (`addLight` ambient = diffuse x 0.12 indoors, mid/high), `?lampamb=` | corners and faces away from lamps take the lamp's warm colour (cheap bounce) | 0 ms, 0 keys, 0 MB; engine rebake | slightly stronger through-wall leak; may pair with floor 0.15 | **decided yes (maintainer); ships in hotfix 16.** Draft (pass 303): `~/opentes3-work/gfx-diffs-combined/r5-50-lampamb.diff`, after `hf16-stack-r2.diff`: `addLight` passes ambient = colour x `[Shaders] web lamp ambient` for interior, non-negative, model-carrying lights (engine default 0.0); page writes 0.12 on mid/high, nothing on low; `?lampamb=0..0.3`, `[fx] off lampamb`, fx= `lampamb`. 0 WebGPU keys (211 unchanged). Proof: s1280 night interiors with/without `?lampamb=0` ([`round5-interior-lighting.md`](round5-interior-lighting.md)) |
| 51 | Round 5 F: fix `?lightquad` to the bulb form (`UseConstant,1 ConstantValue,1.0 QuadraticValue,3/8`; today's switch has no constant term and burns out more) | inverse-square pools, no sconce burn-out, no disc edge | 0 ms, 0 keys; page only | darker rooms without HDR; exterior lamps change unless interiors-only | **decided yes (maintainer); the switch fix ships in hotfix 16** (adopting F as a default stays a look call after frames). Draft (pass 303): `r5-51-lightquad-fix.diff` (page only): `?lightquad=A|B` pushes `UseConstant,1 / ConstantValue,1.0 / UseLinear,0 / UseQuadratic,1 / QuadraticValue,3.0` (A) or `8.0` (B), method 2 so `a = 1/(1 + k (d/r)^2)`; `lookswitches.test.ts` asserts the constant lines. Proof: s1280 night interiors base vs `&lightquad=A` vs `&lightquad=B` |
| 52 | Round 5 I3(a): interior actor shadow aimed from the 4 strongest lamps at the player (smoothed) | NPC shadows point away from the fire | 0 extra passes, 0 keys; rebake | shadow swings when lamps tie | **decided yes (maintainer); ships in hotfix 16.** Draft (pass 303): `r5-52-actorshadow-lamps.diff`: `RenderingManager::updateInteriorLampShadow` (after `mCamera->update`) takes the light manager's last-frame lights (new `getLightTransforms()`), weights each positive lamp by luminance x (1 - d/r) at the player, keeps the 4 strongest, aims `mSunLight` (and so the actor shadow and the cell's directional term) along their weighted direction, z >= 0.35, smoothed `1 - exp(-dt/0.5)`; falls back to the vanilla diagonal at cell load and holds when no lamp reaches. `[Shaders] web lamp shadow` (default false), page mid/high, `?lampshadow=0`, `[fx] off lampshadow`, fx= `lampshadow`. No pass, 0 keys. Look note: the interior directional shading turns with the shadow. Proof: s1280 night interiors with/without `?lampshadow=0`, NPC beside a brazier |
| 53 | Round 5 P1: per-cell L1 irradiance probe grid baked at load from the vanilla lamps (always-bound sampler + frame-block strength) | smoother multi-lamp colour bleed | +0.1-0.2 ms mid, 0.3 iGPU, <2 ms load CPU, <100 KB; 0 keys if uniform-gated (bind layout changes once, WGSL fixtures re-captured) | mostly a blurred P0 without occlusion | later; only if row 50 is not enough; never low |
| 54 | Round 5 S: point-light shadows for the 1-2 nearest interior lamps | true lamp shadows of actors | +0.3-0.6 ms GPU/lamp, +2-4 ms CPU WebGL2 (120 draws), 3 MB/lamp; +2 samplers | not vanilla; walls still leak | no (row 52 instead); revisit as a 1-pass hemisphere on high after rank1 |

## Round 6 rows (pass 318, [`water-sea-wind-far-fade.md`](water-sea-wind-far-fade.md))

| # | item | what players see | cost | risk | ask |
|---|---|---|---|---|---|
| 60 | **Decided: yes, on for every tier (maintainer, 2026-12-22).** Round 6: sea state follows the weather's wind (`windSpeed` frame uniform -> bigger, faster, choppier waves), every tier, `?seastate=`, `[fx] off seastate` | a Thunderstorm/Ashstorm/Blight sea is rough, Clear stays calm | ~6 MADs/pixel, 0 keys, 0 MB; engine rebake | storm waves too busy (tune 1.5x) | yes/no for hotfix 17 (draft `r6-sea-wind.diff`, after r5-52) |
| 61 | Round 6: far-sea tiling fade (6000-16000 u toward a 4x octave + flat), same switch as 60 | no grid on the open sea at 24576 view distance | +1 fetch/pixel, 0 keys | far sea a bit glassy at glare | ships with 60 (one switch) or split |
| 62 | Round 6 (pass 319, [`grass-ground-tint.md`](grass-ground-tint.md)): grass multiplied by the land vertex colour under it (`[Groundcover] web ground tint`), every tier with grass | grass as dark as the shaded ground it stands on, no bright "pasted on" tufts | 16 B/instance, 1 mul/pixel, **1 new WebGPU program** (groundcoverTint=1), 0 MB; engine rebake | too dark on deep VCLR shade (knob: mix 0.8); tinted twins for a2c/normal/opaque grass mods are captured-key only | yes/no for hotfix 17 (draft `r6-grass-tint.diff`, after r6-sea-wind) |
| 63 | No people's shadows indoors on the **low** tier? | rooms run a little faster (not measured). In Arrille's shop no loss can be seen, now in two builds. The second room proves nothing yet: its shadows were missing on both sides again, a fault whose fix (`124d1bbf7`) was not in the build | yes |
| 64 | Pass 321, low tier outdoors (same note, 2 and 3): aerial haze with anisotropy 16 -> 8; actor shadows to 768 | depth in the distance; people keep a shadow to 11 m | est. haze 0.3-0.8 ms on an iGPU, shadows 0.05-0.15 ms CPU, each against a saving | textures slightly softer at grazing angles | not yet: haze needs GPU time on WebGPU first |
| 66 | **Ordered by the maintainer 2026-12-22 (the legal question of `docs/LEGAL.md` is still open).** Pass 323: hosted archives in play order ([`loading-archive-order.md`](loading-archive-order.md)) | ship 58 -> 7 pieces of 2 MB, ship and Seyda Neen 127 -> 27 | 0 ms, 0 MB; one new download for returning players; half a day and a boot recording | the swap needs an engine release; upload hashes must stay those of the genuine files; Seyda Neen straight to Vivec 4.3 -> 7.7 s | yes/no (licence wording); recommend yes |
| 67 | **Decided yes (maintainer, 2026-12-22): on for mid and high; landed as OT3-2213, off on low and on integrated graphics.** Pass 323: the texture's own grain up close ([`textures-sharper-up-close.md`](textures-sharper-up-close.md)) | 60-70% of town and room surfaces and all ground, `?grain=` | est. < 0.1 ms Arc, 0.3-0.5 ms iGPU; 0 keys, 0 MB; engine rebake | ghosts on pictures and trims if the list is wrong | **decided yes**; waits for the bake and its pictures (s2009 `OUTDOOR_LOOKS=grain`, s2005 `S2005_LOOKS=grain`) |
| 68 | **Ordered by the maintainer 2026-12-22.** Pass 323: low tier may spend 3 ms GPU, 0 ms main thread ([`low-tier-looks.md`](low-tier-looks.md)) | haze, grain, stars, shore on low | est. 0.8-2.6 ms GPU on a UHD 620 | no GPU time measured on any integrated GPU yet | yes/no once GPU time (OT3-1893, landed `5dd422188`) has been read |
