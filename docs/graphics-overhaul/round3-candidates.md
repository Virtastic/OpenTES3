# Round 3 candidates: after round 2, toward a modern desktop OpenMW look (pass 293, OT3-1065, notes only)

Round 2 (being landed by other agents: PBR-lite, generated maps, bloom, high vd 24576, sky-only water
reflection, softer shadows, actor skin, interior parity) closes most of the per-pixel gap. What still
separates us from a desktop OpenMW 0.49 + MGE XE-style setup is mostly **distance, motion and nature**.
Read from head `1ab97b69f` (`play/index.html` settings writer ~3718-4180, `openmw/files/shaders/compatibility/`,
`mwrender/sky.cpp`). Every item obeys pass 278's rule (`webgpu-permutation-budget.md` sec. 1): a cheap per-tier
feature is a **uniform branch, not a define**, and must leave the corpus key list (195 keys / 533 sources) unchanged.

## What exists today (facts)

| area | today | built-but-off? |
|---|---|---|
| distant land | `distant terrain = true`, `object paging = true` + active grid, `minSize` 0.02/0.01/0.005, merge factor 250, `lod factor = 1.0`, composite map level/res engine default (only `?complevel=`/`?compres=` QA) | yes: lod factor, composite map resolution, minSize are settings |
| groundcover | `[Groundcover] enabled` never written (engine default false); only mod stacks add `groundcover=` (backlog 301). Vanilla has no grass plugin | shader built (`groundcover.vert` has wind + stomp), **no content** (OT3-1129: licensed mod or procedural) |
| water | `reflection detail = 0`, refraction on; round 2 adds sky-only RTT; depth tint = refraction-depth fog in `water.frag` | shore foam/caustics/uwcolor are hotfix-15 fx (OT3-1743 list) |
| night sky | vanilla `night_01/02` star meshes faded by `mNightFade * mGlareView` (sky.cpp:879) | no; better stars = texture/mesh asset or a sky.frag layer |
| lamps | OpenMW already animates flicker/pulse lights (`LightController`); `max lights = 32`, `maximum light distance = 8192` | flicker yes; **point-light shadows do not exist in OpenMW** |
| rain wetness | `pbrWet` in TIER (mid/high) = round 2 | done in round 2 |
| wind sway | only groundcover gets `windSpeed`; trees/banners/cloth static | new work |
| AA | engine post `edgeaa.omwfx` on every tier; SSAA factor from Options; MSAA via `?aa=` + `antialias alpha test` | TAA new work |
| textures | `anisotropy = 16`, mip linear; vanilla 256 px; replacers are a licence question (`textures-web-formats-replacers-roadmap.md`) | streaming = new work |

## Candidates, scored

| # | candidate | built-but-off vs new | effort | frame cost (low / mid / high) | WebGPU permutations | risk |
|---|---|---|---|---|---|---|
| A | **Distant land quality**: composite map resolution 512->1024 on high, `lod factor` 1.0->1.5 high (sharper/closer terrain LOD), minSize 0.005->0.003 high once vd 24576 is in | built, settings only | S (page) | 0 / 0 / +0.3-0.8 ms GPU, +30-60 MB, draw calls +5-10% far shore | 0 | memory on 8 GB; stacks with row 36's CPU cost: gate on its s994 numbers first |
| B | **Tree and banner wind sway**: vertex sway in objects.vert, weighted by vertex height inside the mesh bounds, only for nodes tagged foliage/cloth at load (name/texture list: `tx_*leaf*`, `*_banner*`, flags) via a per-node `windAmount` uniform | new (groundcover math exists to copy) | M (C++ tagger + ~15 lines GLSL, page TIER.wind + `?wind=`) | 0 / +0.1 / +0.15 ms (VS only) | 0 (uniform branch `windAmount > 0`) | merged object-paging batches lose per-node uniform: sway only active-grid / unmerged nodes, distant trees still; shadow caster must sway the same (shadowcasting.vert) or shadows swim |
| C | **Better night sky**: a high-res star layer + faint Milky Way band in sky.frag on the night dome (procedural hash stars, no asset licence), opacity from the existing `mStarsOpacity` | new, small | S-M | 0 / +0.05 / +0.05 ms | 0 (uniform `starLayer`) | look call (Morrowind's sky is stylised); must vanish under clouds/Ashstorm like vanilla; Masser/Secunda unaffected |
| D | **TAA** replacing edge AA on high | new (needs motion vectors: OpenMW has none in the web build; jitter + history + rejection) | L | — / — / +0.6-1.0 ms, +16 MB at 1080p | +1 pass, a define for velocity output = **violates pass 278** unless velocity is written on every draw | ghosting on fast actors and particles, alpha-tested foliage shimmer under jitter, WebGPU parity. **Not round 3**: SMAA 1x (post only, ~0.3 ms, 0 permutations, area/search textures MIT) is the realistic step up from edgeaa |
| E | **Groundcover density per tier** | shader built, content missing | M (content: OT3-1129 licence or procedural placement from terrain texture IDs) | 0 / +0.5-1.0 / +1-2 ms (instanced, rendering distance 2048/4096) | groundcover already in corpus? verify; if not, +n keys | biggest MGE-look gain but blocked on content + memory; procedural grass is its own spike |
| F | **SSR for water** (= row 37 second half) | new | L | — / — / +1.0-1.5 ms | +1 pass key | edge streaks, WebGPU parity; first thing cut |
| G | **Shoreline depth tint + soft shore**: tint water by refraction depth (`water.frag` already reads depth for refraction) into a shallow turquoise/silt colour, plus depth-faded shore alpha | partly built (depth sampled), new tint curve | S | 0 / +0.02 / +0.02 ms | 0 (uniform `shoreTint`) | clashes with hotfix-15 `uwcolor`/`foam` if both tint: make it one curve; Bitter Coast must stay murky (region-tinted constant) |
| H | **Torch/lamp flicker on the shadow-casting sun? / point-light shadows** | point shadows: new, not in OpenMW | XL | cube maps x6 per light | +defines | **not realistic in the browser**; cheaper substitute: stronger flicker amplitude on fire lights only (`LightController` already does it) = 0 cost, look call only |
| I | **Wet surfaces in rain** | done in round 2 (`pbrWet`) | — | — | — | add ripple-normal on flat wet ground only later |
| J | **Texture resolution/streaming** | KTX2/Basis + replacer path in `textures-web-formats-replacers-roadmap.md` | L | 0 GPU; memory up; download up | 0 | licences (most HD packs are not redistributable); stays a separate roadmap |

## Top 6 for round 3 (ranked)

1. **A. Distant land quality (settings)** - built, page-only, biggest "desktop" signal after vd 24576; prove after row 36.
2. **B. Tree/banner wind sway** - the world stops looking frozen; VS-only, 0 permutations.
3. **G. Shoreline depth tint** - cheap, every coast; fold with hotfix-15 uwcolor into one curve.
4. **C. Procedural night sky** - cheap, no licence, nights are a large share of play.
5. **D'. SMAA 1x on high (instead of TAA)** - better edges than edgeaa without TAA's ghosting/permutation cost.
6. **E. Groundcover spike** - highest look gain, but blocked on content: spike procedural placement + measure, no default yet.

Not in round 3: TAA (motion vectors, permutations), SSR (row 37 follow-up), point-light shadows (not
browser-realistic), texture streaming (licence roadmap). Wet surfaces already ship in round 2.

## Proof shape (all rows)

1 lane, no retry, `HARNESS_LANES=1` on the Arc; A/B as `?x=0` vs on in s989 (mid+high, WebGL2 and WebGPU),
stills in s990/s1280; bar = `perf-budget.md` per tier **on top of round 2's measured increment**. Each WebGPU
change must show the corpus key list byte-identical (195/533) or name the added keys.
