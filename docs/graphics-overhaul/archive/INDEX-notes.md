# Graphics overhaul notes (OT3-1065): index

Notes only: research on how to make the browser game look and run better, keeping the Morrowind
look and adding no HUD. Nothing here is implemented; each candidate is a separate decision for the
maintainer. One file per topic in this directory; each gives the current state with evidence, how
to improve it, cost, browser and multiplayer risk, rebake/asset needs, licensing and a priority.

Priorities: **P0** do next (high value, small effort, no product risk); **P1** worth doing soon;
**P2** worth doing after the P0/P1 set or behind a look decision; **P3** listed, not recommended now.
Effort: S = hours to 2 days, M = 3-10 days, L = 2+ weeks.

Ticket rules and history live in two files here: `STANDING-INSTRUCTIONS.md` (the maintainer's dated rules: notes
only, no tickets until he says so, every comment on OT3-1065 is a "📎 <file>" comment updated in place, the
realism track, a how-to at the end of every note) and `SESSION-LOG.md` (every research pass's summary).

## Ranked top 10

Backlog tickets filed from these notes (2026-12-01): OT3-1068 (AA pass), OT3-1069 (atlas measure), OT3-1070
(mipmaps), OT3-1071 (stable light cut), OT3-1072 (demo out of openmw.data), OT3-1073 (single-pass terrain),
OT3-1074 (WebGL2 draw/GPU telemetry), OT3-1075 (texture-remap fix kind). Existing: OT3-1048 (cascades), OT3-1049.
Second agent's pass (2026-12-01): no tickets filed (maintainer: notes become tickets only when he says so); new
items are notes only.

| # | what | note | pri | effort | rebake |
|---|---|---|---|---|---|
| 1 | **An SMAA (MIT) or FXAA-style pass in the post chain.** The default game has no anti-aliasing at all: post-processing is on by default and forces the scene single-sample, and the only web AA is SSAA through the Options dropdown (off by default, 2.25-4x fragment cost). Hair cards and alpha-tested flora are the worst edges. | `post-antialiasing.md` (OT3-1068) | P0 | S-M | engine + WG5 |
| 2 | **Settle "dark to light" with s1280 on the bake of 7cc68555** (it carries the radial shadow fade and the 32-light cap): first make the detectors see night changes (they use absolute levels; night frames average 17-20), add a `DRAWUP_QUERY` so the same run repeats with `&noshadow=1`, `&maxlights=8`, `&gamma=1`, and add the Bitter Coast rock pose. Scenario-only, no rebake. | `lighting-dark-to-light-s1280.md` (relates to OT3-1032) | P0 | S | none |
| 3 | **Measure, then default on, the load-time texture atlas** (OT3-211, built and off "until measured"). `MESH-HANDFIX.md` puts it at -59% of the top-100 meshes' draws on top of the alpha fixes; the frame is CPU-bound on draws. | `meshes-alpha-atlas-drawcalls.md` (OT3-1069) | P0 | S | none to measure |
| 4 | **Night posterization:** the 8-bit scene through the 1.2 gamma leaves output levels 1, 2, 5, 7, 9, 12, 15, 18 unused (counted on the s992 night stills), so night gradients band and the bands slide as the camera turns. A +-0.5 LSB dither at the scene write fixes it for free; an `RGBA16F` scene also serves the tone curve. | `post-tonemap-bloom-grading.md` | P1 | S (dither) / M (float) | engine + WG5 |
| 5 | **Take the free demo's 139 MB out of `openmw.data`**: live cold boots spend 18-25 s before the engine starts (2 of 8 boots on 2026-12-01), most of it this 33.7 MB brotli download that no online player reads; it repeats after every release. | `loading-boot-and-streaming.md` (OT3-1072) | P1 | S-M | engine |
| 6 | **Count the actors' draws, then merge each NPC's body parts.** An NPC is ~22-25 draws (12 body textures for a Dark Elf male, read from the NIFs), drawn again into the shadow map, skinned on the CPU with a full vertex re-upload each frame; towns show 15-40 characters. Per-texture merge plus the OT3-211 block atlas takes a bare body to ~3-4 draws; GPU skinning after. | `actors-npc-draws-skinning.md` | P1 | S (count) / M-L | hook: engine |
| 7 | **Mipmaps for the ~137 world textures that ship without them** (armour, clothes, weapons; counted from the retail BSAs): built in the browser, so they stop shimmering on NPCs at range. | `textures-missing-mipmaps.md` (OT3-1070) | P1 | S | engine |
| 8 | **A stable light cut** (distance to the bound, not its centre; hysteresis) and OT3-1049 in the same function, so lamp pools stop popping wherever more than 32 lights reach a chunk. Run #2 first. | `lighting-light-limits.md` (OT3-1071) | P1 | S | engine |
| 9 | **Two shadow cascades with a blend band** (OT3-1048): shadows to ~58 m instead of 15 m on high, and half the shadow memory (2 x 4096 instead of 8192). | `shadows-reach-softness.md` (OT3-1048) | P1 | M | engine + WG5 |
| 10 | **Telemetry that tells CPU from GPU, then a GPU-aware tier:** add a coarse GPU token, the render size, the SSAA factor and draws to the `[telemetry]` line (two live sessions ran an Intel UHD 630 on the high tier: 256 MB shadow map, 4 MP cap, nothing lowers resolution), then cap integrated GPUs at mid shadows and add dynamic resolution. | `perf-low-tier-laptops.md`, `perf-cpu-draw-calls.md` (OT3-1074) | P1 / P2 | S / M | page |

Next in line: the texture-remap fix kind (`meshes-fixes-smoothing.md`, OT3-1075, P1, S); re-judging water
reflections on a bake with OT3-1016 (`water-reflection-shore.md`, P1, S); a night shadow floor and keeping the
night light off the horizon (`shadows-night-light-and-band.md`, P2, S: a look call); night and interior
readability without more gamma (`lighting-ambient-interiors-night.md`, P2); single-pass terrain splatting
(`terrain-single-pass-triplanar.md`, OT3-1073: now estimated at only 7-9% of a frame's draws, so a GPU/iGPU item,
P1 for laptops, P2 for the CPU-bound frame); weather particle occlusion on (`sky-weather-sunglare-particles.md`,
P2, S); depth-only SSAO and CAS sharpening (`post-ssao-sharpen.md`, P2); soft shadow PCF (P2, S); clustered
lighting on WebGPU (P2, L); MOP as a served mod, a maintainer decision (`meshes-mop-served-mod.md`: the OT3-278 mod
route already serves one mod set to the browsers and the peer; no plugin, so no table change).

## Realism track (ranked; maintainer's direction 2026-12-01)

The maintainer wants the game to look more realistic as well as cleaner and faster, with Morrowind's
architecture, palette and mood kept. Full note with per-tier budgets, ports and licences: `realism-track.md`.
Its dependencies come first: the AA pass (#1), the night posterization fix (#4) and the mipmaps (#7).

| # | item | low | mid | high | effort |
|---|---|---|---|---|---|
| R1 | HDR scene + filmic tone map, later eye adaptation | RGBA8 + dither, shoulder curve | RGBA16F filmic | + eye adaptation | M |
| R2 | GTAO/SSAO + contact shadows + soft PCF | off | half-res SSAO | GTAO + contact + PCF | M |
| R3 | Aerial perspective, height fog, god rays | aerial tint | + height fog | + sun shafts | S-M |
| R4 | Water: depth colour, shore foam, reflections/SSR | foam + depth colour | same | + reflections or SSR | S-M |
| R5 | Normal and gloss maps generated in the browser from the player's own textures | off | on | on | M-L |
| R6 | Higher-resolution textures (server upscale for verified owners, or in-browser upscale) | vanilla | 2x terrain/architecture | 2x | L + legal |
| R7 | Skin wrap lighting, hair anisotropic highlight | vanilla | skin | skin + hair | S-M |
| R8 | Sky scattering tint, cloud parallax | vanilla | tint | + parallax | M |
| R9 | Grass/groundcover (licensed mod or procedural) | none | sparse | dense | M + assets |

## All notes

| file | title | area | pri | effort |
|---|---|---|---|---|
| `lighting-light-limits.md` | Point lights: the per-object cap, light pops, clustered lighting | lighting | P1 / P2 / P3 | S / L / L |
| `lighting-ambient-interiors-night.md` | Ambient, interiors, nights, per-pixel lighting, torches | lighting | P2 | S |
| `lighting-fog-view-distance.md` | Fog, view distance, aerial perspective | lighting/sky | P2 / P3 | S |
| `sky-weather-sunglare-particles.md` | Sky, weather, sun glare, rain occlusion, particles | sky/weather | P2 / P3 | S |
| `shadows-reach-softness.md` | Shadow reach, cascades, soft edges, night shadows | shadows | P1 / P2 | M / S |
| `textures-missing-mipmaps.md` | 137 world textures without mipmaps | textures | P1 | S |
| `textures-compression-ktx2-basis.md` | BC on the web, KTX2/Basis, clients without S3TC | textures | P3 (P2 for mobile) | S |
| `upstream-openmw-community.md` | Upstream 0.49-0.52, MGE XE, community shaders, MOP/PfP/Atlas, texture packs, licences | upstream | P1 / P2 / P3 | varies |
| `meshes-fixes-smoothing.md` | Vanilla mesh defects, the fix list, load-time smoothing | meshes | P1 / P2 / P3 | S / M / M |
| `meshes-alpha-atlas-drawcalls.md` | Alpha test, the texture atlas, instanced statics | meshes/perf | P0 / P1 / P2 | S / S / L |
| `terrain-single-pass-triplanar.md` | Terrain: one draw per texture layer (2.4-5.6 per chunk, counted), single-pass splatting, triplanar slopes, detail texture | terrain/perf | P1 / P2 / P3 | L / S / S |
| `meshes-distant-land-objects.md` | Distant land (OT3-811), object paging, LOD, groundcover | meshes/terrain | P1 / P2 / P3 | S / L / M |
| `water-reflection-shore.md` | Water reflections, refraction, shore, SSR | water | P1 / P2 / P3 | S / S / L |
| `post-antialiasing.md` | Anti-aliasing: SMAA/FXAA, MSAA under post, SSAA | post | P0 / P1 / P2 | S / L / S |
| `post-tonemap-bloom-grading.md` | Tone mapping, HDR targets, night posterization (dither / float scene), bloom, eye adaptation, LUT grading | post | P1 / P2 / P3 | S-M |
| `post-ssao-sharpen.md` | Depth-only SSAO, CAS sharpening, pass normals | post | P2 / P3 | M / S / L |
| `perf-cpu-draw-calls.md` | CPU-bound frame, draws, counters, culling, threads | performance | P0 / P1 / P2 | S-L |
| `perf-memory-gpu-budget.md` | wasm heap, GPU memory, Firefox WebGPU heap limit | performance | P1 / P2 | S |
| `lighting-dark-to-light-s1280.md` | "Dark to light": what s1280 must capture (night-blind thresholds, missing stats hooks, attribution passes) | lighting/measure | P0 | S |
| `shadows-night-light-and-band.md` | The night light (the sun on a second orbit, horizontal at 20:00/06:00), night shadow strength, the black rock band | shadows | P1 / P2 | S |
| `actors-npc-draws-skinning.md` | NPC draws (22-25 each), CPU skinning, body-part merge, GPU skinning, faces | characters/perf | P1 / P2 / P3 | S / M-L / L |
| `perf-low-tier-laptops.md` | Tier by memory only, iGPUs on high, no dynamic resolution, telemetry fields | performance | P1 / P2 / P3 | S / M |
| `meshes-mop-served-mod.md` | MOP permissions re-checked, AIO normal maps not hostable, serving MOP to browsers and peer | meshes/upstream | P1 (decision) | S |
| `effects-spell-vfx.md` | Spell/hit effects: shapes and particle systems per effect (first look; `cure_hit` is 44 shapes) | effects | P2 | - |
| `realism-track.md` | The realism track: HDR/filmic, AO, aerial fog and god rays, water, generated normal maps, upscaling routes, skin/hair, sky, grass; per-tier budgets and licences | realism | P1 / P2 | S-L |
| `loading-boot-and-streaming.md` | The demo inside `openmw.data`, release re-downloads, hitches | loading | P1 / P2 | S-M |
| `renderer-webgpu-webgl2.md` | What each item means for both renderers; WebGPU-only wins | renderers | P1 / P2 | - |

## Evidence used (first pass, 2026-12-01)

- Screenshots read: s989 (wg-1d7e11cf: Seyda Neen street/coast, Balmora rooftops) and s992 night walk
  (88b3e8a1: Balmora street, region south, interior) under `~/opentes3-work/logs/*-evidence`.
- Numbers: `measure-renderer-ab-high.json` (wg-1d7e11cf); 24 h of live `[telemetry]` lines (5
  visible sessions, read-only `docker logs` on the VPS); a read-only DDS header scan of the three
  retail BSAs (6307 textures).
- Web research: web3dsurvey.com (WebGL2/WebGPU capability shares), OpenMW docs and CHANGELOG, GitHub/
  GitLab repos of the community shaders, Nexus permission lines (from search snippets; re-check).
- A read-only count of the land texture layers per cell and chunk from the masters' LAND `VTEX` records, and of the `LTEX` textures' sizes.
- Not yet available: s1280 (the draw-up) has never run; no s905/s850 result is stored.

## Evidence used (second agent, 2026-12-01)

- s1280/s850/s905: no output anywhere; all three SKIP in every stored sweep (MEASURE_ON). OT3-648 was closed by
  the maintainer: loading numbers come from live players. The bake of 7cc68555 (2026-12-01 04:06) carries
  87c2a84a and 9058ab79.
- Live `[boot]`, `[gl]` and `[telemetry]` lines, read-only from the VPS (8 boots, 2026-12-01 02:59-03:54 UTC;
  aggregated, no addresses or session ids kept).
- The s992 night stills re-read pixel by pixel (the rock band; the dark-level histogram).
- Read-only scans of the retail masters and BSAs: the refs around the s992 rock pose, its NIF material, body part
  shapes and textures, head/hair/body texture sizes, and a model of the terrain quadtree's chunk choice with the
  per-chunk layer counts (the scripts live in the agent's scratchpad, not the repo).
- Engine code: the night sun orbit (`weather.cpp`), `setSunDirection`, CPU skinning (`riggeometry.cpp`), the
  terrain LOD callback, the navmesh tile key; the mod route (`mwdata-routes.ts`).
- Permission pages through search quotations (Nexus still 403s automated reads).
- Every note is also on OT3-1065 as one comment per file (maintainer's rule); `.plane-comments.json` maps each
  file to its comment id, and a changed file updates that same comment.
