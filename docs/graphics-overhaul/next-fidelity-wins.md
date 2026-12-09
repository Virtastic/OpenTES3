# Next fidelity wins after the hotfix-15 five (pass 274, 2026-12-09)

The maintainer asked to "significantly increase graphics looks and fidelity". Hotfix 15 already turns on god
rays, aerial haze, real water, HDR filmic + eye adaptation and SSAO (DECISIONS-PENDING rows 28-32). This note
ranks the next five visible upgrades that are realistic in the browser, checked against head `46d352e30`.
Notes only: no code from this ticket.

**Already on, not candidates:** soft particles (`soft particles = true` unless `?nosoft=1`, play/index.html:4005);
distant terrain + object paging (`distant terrain = true`, `object paging = true`, :3716).

Frame budgets are the per-tier bars in `~/opentes3-work/perf-budget.md` (high +2.0/+3.0 ms p50/p95, mid +1.0/+1.5).

| rank | upgrade | built? | how it turns on | frame cost (mid / high) | effort | main risk |
|---|---|---|---|---|---|---|
| 1 | PBR-lite materials (GGX + Schlick by material class, specular AA, wetness, glass, ambient specular on high) | **built, off** (OT3-1199/1181/1208, b31d5d9ac, a3f3ece2f) | `PBR_TIER_DEFAULTS = true` (play/index.html:3643); `?pbr=1` | est. +1.0 / +2.0 ms (budget-sized; not yet measured on s990) | S once the call_once fix lands | boot spin, below |
| 2 | Generated normal + gloss maps for vanilla textures | **built, off** (OT3-1157, a7b8918b1) | default for `__genNormals` (:3627) returns `TIER.genNormals` (mid 1, high 2); `?gennormals=` | near 0 per frame (made in idle frames under genFrameMs 20/18); +48 / +96 MB GPU (genBudget) | S + the same fix | boot spin; memory on 8 GB machines |
| 3 | Bloom on the HDR scene | **shader built** (`bloomlinear.omwfx`, 16f), only reachable through `?pp=1&ppchain=bloomlinear,...` (:4024) | new `BLOOM_TIER_DEFAULTS` + `bloom` column in TIER (high, then mid), chained after eyeadapt | est. +0.3 / +0.6 ms (half-res chain) | S (page wiring + s989 leg) | glare on bright sky with filmic off; needs HDR (row 31) on, so ride its tiers |
| 4 | Farther view on high (16384 -> 24576 with distant statics) | **built**, a number (`TIER.vd`, :3619; fog 24576 already approved 2026-11-30) | high `vd: '24576'`, keep `minSize 0.005` | CPU draw calls +15-30% far-shore (s994), est. +1-2 ms high; memory +100-200 MB | XS | WebGPU far-shore frame (perf-webgpu-s994-far-shore-frame.md); paging hitches on crossings |
| 5 | Water reflections: sky-only reflection RTT now, SSR later | **diff ready** for OT3-1692 (`water-sky-only-reflection-rtt.md`, DECISIONS-PENDING row 22); SSR not built | apply the diff; SSR = new pass reading the depth + HDR scene | sky-only: saves time vs full reflection; SSR est. +1.0-1.5 ms high only | sky-only S; SSR L | SSR edge streaks at screen borders; WebGPU parity |

Honourable mentions (smaller or not ready): cloud/sky upgrade (sky-weather-tiers-and-shared-sky.md: needs new
cloud assets, licence work); character rim/wrap lighting for actors (no code; would ride PBR-lite's class table);
texture replacers (textures-web-formats-replacers-roadmap.md: download size and licences dominate).

## 1 and 2: the materials.yaml call_once spin is still there (pass 231 re-check)

`Resource::sharedMaterials` (openmw/components/resource/materialsvfs.cpp:16) is unchanged: a function-static
`std::call_once` that reads `materials/materials.yaml` from the VFS. Callers: shadervisitor.cpp:428,
scenemanager.cpp:499, generatedmaps.cpp:157/249. Nothing in `apps/` warms it, so the first caller can be a loader
thread (preload / paging); the main thread then waits on the once-flag, and on wasm pthreads that is a busy spin,
or a deadlock if the loader's VFS read is proxied to the main thread. That is exactly what PBR on or generated
maps on reaches.

Fix before flipping either default (small, engine): call `Resource::sharedMaterials(vfs)` once on the main thread
in engine init right after the VFS is built, before any worker starts (apps/openmw/engine.cpp), and a static test
that the warm call precedes the first `WorkQueue`/preload start. Then the once-flag is always already done. Needs
the syn-hooks check and a rebake; proof: s990 with `MEASURE_LOOK_TICKETS=1199,1157` on 1 lane, plus a boot-only
run (s1602) with `?pbr=1&gennormals=2` to show no boot hang.

## Proposed order

1. Warm-call fix (engine) + PBR-lite and generated maps on mid/high: biggest change in how every surface reads,
   already built. One s990 measure decides the defaults.
2. Bloom wired as a tier default, measured with the HDR leg of the hotfix-15 s989 plan.
3. High view distance 24576 (s994 + s990 far-shore before/after).
4. OT3-1692 sky-only reflection (row 22), then an SSR spike as its own ticket.

Cut order if over budget: high view distance > bloom > ambient specular (pbrAmbient) > generated gloss.
