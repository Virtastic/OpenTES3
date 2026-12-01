# Graphics overhaul notes (OT3-1065): index

Notes only: research on how to make the browser game look and run better, keeping the Morrowind
look and adding no HUD. Nothing here is implemented; each candidate is a separate decision for the
maintainer. One file per topic in this directory; each gives the current state with evidence, how
to improve it, cost, browser and multiplayer risk, rebake/asset needs, licensing and a priority.

Priorities: **P0** do next (high value, small effort, no product risk); **P1** worth doing soon;
**P2** worth doing after the P0/P1 set or behind a look decision; **P3** listed, not recommended now.
Effort: S = hours to 2 days, M = 3-10 days, L = 2+ weeks.

## Ranked top 10

Backlog tickets filed from these notes (2026-12-01): OT3-1068 (AA pass), OT3-1069 (atlas measure), OT3-1070
(mipmaps), OT3-1071 (stable light cut), OT3-1072 (demo out of openmw.data), OT3-1073 (single-pass terrain),
OT3-1074 (WebGL2 draw/GPU telemetry), OT3-1075 (texture-remap fix kind). Existing: OT3-1048 (cascades), OT3-1049.

| # | what | note | pri | effort | rebake |
|---|---|---|---|---|---|
| 1 | **An SMAA (MIT) or FXAA-style pass in the post chain.** The default game has no anti-aliasing at all: post-processing is on by default and forces the scene single-sample, and the only web AA is SSAA through the Options dropdown (off by default, 2.25-4x fragment cost). | `post-antialiasing.md` (OT3-1068) | P0 | S-M | engine + WG5 |
| 2 | **Measure, then default on, the load-time texture atlas** (OT3-211, built and off "until measured"). `MESH-HANDFIX.md` puts it at -59% of the top-100 meshes' draws on top of the alpha fixes; the frame is CPU-bound on draws. | `meshes-alpha-atlas-drawcalls.md` (OT3-1069) | P0 | S | none to measure |
| 3 | **Mipmaps for the ~137 world textures that ship without them** (armour, clothes, weapons; counted from the retail BSAs): built in the browser, so they stop shimmering on NPCs at range. | `textures-missing-mipmaps.md` (OT3-1070) | P1 | S | engine |
| 4 | **A stable light cut** (distance to the bound, not its centre; hysteresis) and OT3-1049 in the same function, so lamp pools stop popping wherever more than 32 lights reach a chunk. Run s1280 at night first. | `lighting-light-limits.md` (OT3-1071) | P1 | S | engine |
| 5 | **Two shadow cascades with a blend band** (OT3-1048): shadows to ~58 m instead of 15 m on high, and half the shadow memory (2 x 4096 instead of 8192). | `shadows-reach-softness.md` (OT3-1048) | P1 | M | engine + WG5 |
| 6 | **Take the free demo's 139 MB out of `openmw.data`**: every online player downloads it (33.7 MB brotli) on every first visit and every release. | `loading-boot-and-streaming.md` (OT3-1072) | P1 | S-M | engine |
| 7 | **The texture-remap fix kind** and the 58 meshes whose texture is in no BSA (the checker texture today). | `meshes-fixes-smoothing.md` (OT3-1075) | P1 | S | engine |
| 8 | **Re-judge water reflections** on a bake with OT3-1016: the 2026-11-28 A/B that kept sky-only judged a reflection clipped in the wrong frame. Then terrain+statics on high with a short reflection distance. | `water-reflection-shore.md` | P1 | S (A/B) | none for the A/B |
| 9 | **Count draws and time the GPU on WebGL2** (a JS counter in the context wrapper, timer queries where available) in the telemetry line, so every later change is measured on real players' machines. | `perf-cpu-draw-calls.md` (OT3-1074) | P1 | S | page; engine for timers |
| 10 | **Night and interior readability without more gamma:** a night-ambient multiplier and a shoulder tone curve, A/B'd at night (a look call). | `lighting-ambient-interiors-night.md`, `post-tonemap-bloom-grading.md` | P2 | S-M | engine |

Next in line: single-pass terrain splatting (`terrain-single-pass-triplanar.md`, OT3-1073, P1, L: every near terrain chunk is drawn and lit once per texture layer, 2.4-3.7 times on average), weather particle occlusion on (`sky-weather-sunglare-particles.md`, P2, S), depth-only
SSAO and CAS sharpening (`post-ssao-sharpen.md`, P2, M/S), soft shadow PCF (P2, S), clustered
lighting on WebGPU (P2, L), MOP as a served mod after a permission and collision plan
(`upstream-openmw-community.md`, P1 to investigate).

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
| `post-tonemap-bloom-grading.md` | Tone mapping, HDR targets, bloom, eye adaptation, LUT grading | post | P2 / P3 | S-M |
| `post-ssao-sharpen.md` | Depth-only SSAO, CAS sharpening, pass normals | post | P2 / P3 | M / S / L |
| `perf-cpu-draw-calls.md` | CPU-bound frame, draws, counters, culling, threads | performance | P0 / P1 / P2 | S-L |
| `perf-memory-gpu-budget.md` | wasm heap, GPU memory, Firefox WebGPU heap limit | performance | P1 / P2 | S |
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
