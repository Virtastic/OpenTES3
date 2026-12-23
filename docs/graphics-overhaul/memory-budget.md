# Memory budget on low-end devices (pass 191, 2026-12-04)

> **Rebuild (pass 328): to be watched, step 1 on.** New memory comes on top while both paths exist: about 0.3 KB a group in step 1; about 27 MB if part cull's design is taken (`cull.md`, computed).
>
> **Pass 321: every `usedMb` figure here is wrong** (the counter only drifts down; finding 424, OT3-1819). The
> 456-651 MB baseline, its breakdown, the low-tier sum, the 1100/1600/2200 budgets and K7 fall; K1's 80-200 MB and the GPU
> figures stand. `usedMb` is `sbrk(0)` from OT3-1819 on and never falls: K1's and K34's A/B need two boots. See
> [`used-memory-rebase.md`](used-memory-rebase.md).

Notes only (OT3-1065). Evidence is code reading plus the telemetry numbers quoted in the brief
(`heapMb=1536` fixed, `jsMb` 437-493, `usedMb` 456-651). No run, no profile, no bake was made.
It builds on `perf-memory-loading-caches.md` (pass 83: M1 usedMb telemetry = OT3-1547, C1 cache
expiry = OT3-1548) and does not repeat it. Figures marked *est.* are estimates from code and file
sizes, not measurements.

## What we have now

| knob | where | value |
|---|---|---|
| wasm initial / max memory | `wasm-build/link-openmw.sh:282,293` | 1.5 GiB / 16 GiB, `ALLOW_MEMORY_GROWTH=1`, `MALLOC=mimalloc` |
| tier choice | `play/index.html:3425-3445` (`navigator.deviceMemory`) | low: vd 8192, paging min size 0.02, shadow 2048x1, rtt 512, **lru 48** (96 MB JS) |
| memory watch | `play/index.html:960-1070` | budgets low 2048 / mid 3072 / high 4096 MB, judged on `heapMb` (the buffer size) |
| used heap | `play/index.html:575-595` (OT3-1547) | `usedMb`/`peakUsedMb` from `mi_process_info` (committed bytes) |
| decoded image copies | `openmw/apps/openmw/engine.cpp:1037` | `setUnRefImageDataAfterApply(false)` "for better state sharing": **every texture stays in the wasm heap after its GL/WebGPU upload** |
| S3TC | `components/resource/imagemanager.cpp:56-120` | DXT kept compressed when the GPU has S3TC; **decoded to RGB(A) on the CPU when it does not** (most Android GPUs, iOS) |
| resource cache expiry | engine default `[Cells] cache expiry delay = 5` | page sets nothing (OT3-1548 adds `?cacheexpiry=`) |
| preload | page | doors and exterior grid off, `preload cell cache max = 18` on every tier, `preload instances = true` (engine default) |
| sound buffers | `settings-default.cfg [Sound]` | `buffer cache min = 56`, `max = 64` MB, all tiers |
| composite maps | page | engine defaults unless `?complevel=`/`?compres=` |

## What dominates

**`heapMb` is not a cost.** Chrome reserves the wasm memory and commits pages on first touch, so the
fixed 1536 says nothing about RAM; the tab's real cost is roughly `usedMb + jsMb + GPU`. (On Windows
the reservation does count against commit charge, which matters only on machines near their page-file
limit.) The memory watch budgets judge `heapMb`, so they never fire; see K5.

**`usedMb` 456-651 (wasm heap, committed)**, *est.* breakdown:
- **Textures, held twice.** With unref off, each texture's decoded `osg::Image` stays in the heap after
  upload, besides the GPU copy. Vanilla textures are DXT1/DXT3 at 256-512 px; with mips a 512 px DXT1 is
  about 175 KB, DXT3/5 about 350 KB. An exterior town view references some 400-700 textures:
  *est.* 80-200 MB. **Without S3TC the same set decodes to RGBA: 4-8x, i.e. 400 MB to over 1 GB** — on a
  phone this alone breaks the low tier.
- **Distant land.** Terrain QuadTree chunks, composite maps (their source images stay resident too) and
  object-paging merged geometry out to vd 8192 (low) / 16384 (high). This is the exterior-only share and
  the main reason exteriors sit at the top of the range; *est.* 100-200 MB on high, half that on low.
- **Scene templates and NIF data** for the active 3x3 grid plus 5 s of expired cells, Bullet shapes, the
  ESM store (Morrowind+Tribunal+Bloodmoon records, *est.* 60-100 MB, fixed), Lua, MyGUI atlases.
- **Interiors** drop distant land and most of the texture set; expect the low end of the range (the
  456 MB lines are likely interiors or the chargen ship; confirm with a cell tag on the telemetry line).

**`jsMb` 437-493 (JS heap, outside the wasm memory)**, *est.*: the MEMFS copy of `openmw.data`
(about 205 MB raw), the streamfs LRU (96 / 192 / 384 MB by tier), decoded Web Audio buffers from the
OpenAL glue (emscripten keeps OpenAL buffers as `AudioBuffer`s, up to the 64 MB sound cache, stored as
float32 so twice the 16-bit PCM size), and the page itself. That the high tier's number is under
205+384 suggests the LRU was not full in those lines, or the data package is partly freed; measure.

**GPU (not in either number):** the GPU copies of textures, shadow maps (2048^2 depth = 16 MB on low),
the water RTT (512^2 on low), the framebuffers at device pixel ratio.

## Browser limits on small devices

- **Desktop Chrome/Edge, wasm64:** the memory max is 16 GiB; the practical limit is the machine. A
  4 GB Chromebook or laptop has about 1.5-2 GB for one renderer before the OS (or Chrome's own OOM
  handling) kills the tab ("Aw, Snap" / error code Out of Memory). Our low tier today is about
  0.5-0.65 GB wasm + 0.45 GB JS + GPU: **already near that line on a 4 GB machine.**
- **Android Chrome:** Memory64 shipped with desktop in Chrome 133; the OS low-memory killer, not the
  wasm limit, sets the ceiling. Background tabs die first; a foreground renderer on a 4 GB phone is
  commonly killed somewhere around 1-1.5 GB. Most Android GPUs have no S3TC (ETC2/ASTC only), so the
  texture decode cost above applies. To verify on a real device before acting.
- **iOS / iPadOS Safari:** WebGPU shipped in Safari 26. **Memory64: not shipped in Safari as far as
  public sources known to this pass show** (pass 192, from memory, no fetch): Chrome/Edge 133 and
  Firefox 134 shipped it in early 2025 (the Wasm 3.0 set); WebKit's implementation was in progress behind
  a flag, and no Safari release notes up to Safari 26 list it. *Uncertain:* a Safari 26.x point release
  may have shipped it since; check webkit.org release notes / caniuse "wasm-memory64" on a real device
  before any iOS claim. Every iOS browser is WebKit, so Chrome on iOS is the same answer. Without it the
  wasm64 build does not start at all, so iOS is out today regardless of memory. When it arrives, iOS kills a tab's web content
  process at roughly 1-1.5 GB on most devices, and Apple GPUs before the M-series lack S3TC (BC formats
  are available only on Apple silicon Macs / M-series iPads with `texture-compression-bc`).
- **Firefox:** reports no `deviceMemory`, so it always lands on mid (page comment at 3426).

## Cuts for the low tier (target 100-300 MB)

| id | change | saves (*est.*) | cost | risk | rebake | priority |
|---|---|---|---|---|---|---|
| **K1** (OT3-1653) | `setUnRefImageDataAfterApply(true)` on low (or every tier), behind `[General] web unref image data` + `?unrefimg=` | 80-200 MB wasm with S3TC; 400 MB+ without | S | state sharing (comment at engine.cpp:1037): images reused by a later StateSet re-upload from nothing; WebGL context loss and the WebGPU backend's upload path must not need the CPU copy after apply; the local map / saves / MyGUI set their own unref already | yes (C++) | **P1** |
| **K2** (OT3-1656) | Top-mip drop on low: in `ImageManager`, for images over 512 px (or all, with a tier flag), drop the base level when the file has mips (`?mipskip=1`) | 50-75% of the texture bytes on both CPU and GPU, *est.* 40-120 MB vanilla, far more with replacer packs | S-M | look call (softer textures on low); DXT blocks need mips sizes ≥4 | yes | P2 |
| **K3** (OT3-1654) | Sound buffer cache on low: `buffer cache min = 16`, `max = 24` (**exact diff with K4: `K34-lowtier-caches.diff`**, pass 194) | up to 40 MB counted, ~80 MB of float32 AudioBuffers in JS (pass 194) | XS page-only | more first-play misses (streamfs already prefetches common sounds, page 5450) | no | P2 |
| **K4** (OT3-1654) | Low preload/paging: `preload cell cache max = 8`, `preload instances = false`, `composite map resolution = 256`, `max composite geometry size` default, keep `cache expiry delay` 5 on low | pass 194: ~0 for the preload lines on today's settings (preload doors/grid already off); composite 256 ~25-60 MB **GPU** *est.*; look call on the composite line | XS page-only | small extra hitch on crossings (preload already mostly off on this build) | no | P2 |
| **K5** (OT3-1655) | Memory watch judges `usedMb + jsMb` (not `heapMb`), budgets low 1100 / mid 1600 / high 2200 MB (provisional); **exact diff ready: `~/opentes3-work/gfx-diffs-combined/fix-OT3-1655.diff`** (page + `clientmemory.test.ts`, new test fails before, 7/7 after). Usage levels are `[mem]` lines only, no note on screen; the rejoin note still shows on a failed growth, as today. Engine without `_mi_process_info`: old heapMb judgement. Dropping K3/K4 caches on `warn` is a later step | a guard, not a saving | S page-only | false warns if `jsMb` is unavailable (Firefox: no `performance.memory`) | no | P2 |
| **K6** (done 2026-12-23, finding 1661: 65 MB on WebGPU, 78 MB on WebGL2, page only) | Free the MEMFS `openmw.data` blobs that are read once at boot (fonts, ICU, shaders after compile) or mount the package lazily | up to ~100-200 MB JS, *est.* | M | anything that rereads a freed file breaks; needs a per-file read audit | link change | P3 |
| **K7** | Smaller `INITIAL_MEMORY` on low (page hands a 768 MB `wasmMemory`) | ~0 RSS; only Windows commit charge | M | pthreads + mimalloc growth stalls | yes | P3 (pass 83 M2 stands) |
| **K8** | Non-S3TC GPUs: transcode at load to ETC2/ASTC instead of RGBA (the KTX2/Basis note, archived `textures-compression-ktx2-basis.md`) | 4-8x on those GPUs | L | new asset pipeline | assets + rebake | P3 until mobile is a target |

**K1 exact diff (pass 193):** `~/opentes3-work/gfx-diffs-combined/K1-unref-image.diff` (sha256 `38599881dd15`,
NOT applied). Finding while writing it: `SceneManager::mUnRefImageDataAfterApply` is a **dead store**. Nothing
reads it, so flipping the engine.cpp:1037 line alone would change nothing. The diff:
- adds `[General] web unref image data` (default `false`, settings-default.cfg + general.hpp);
- passes `mUnRefImageDataAfterApply` into `SetFilterSettingsVisitor` (scenemanager.cpp, after the atlas, which reads
  the images, and before the shader visitor), which marks a texture `setUnRefImageDataAfterApply(true)` only when
  every image has a file name and is not `DYNAMIC` (render targets and code-made images keep theirs);
- engine.cpp passes the setting, but under `#ifdef OMW_WEBGPU` always `false`;
- the page writes `web unref image data = true` on the low tier, `?unrefimg=1/0` forces it.
- Test `server/test/k1-unref-image.test.ts`: 4/4 fail before, 4/4 pass after (skips without openmw/ and play/).
  `syn-hooks.sh` on scenemanager.cpp, engine.cpp, general.hpp: ok with and without `OMW_TEST_HOOKS` (the script
  defines `OMW_WEBGPU`, so the GL2 `#else` line, one setting read, is checked only by the bake).

K1 risks:
- **WebGPU**: the bridge records textures from the CPU copy after the hidden GL upload (`osg_wgpu_bridge.cpp`
  OT3-248 returns nullptr and counts "missing" for an unref'd texture), so K1 would blank every world texture there.
  The diff compiles it out of the WebGPU engine; a runtime renderer switch inside one engine would need the same guard.
- **WebGL context loss**: OSG cannot re-upload a texture whose image is gone; after a lost/restored context those
  textures stay black until the cell reloads (ImageManager's cache may still hold the image, but the texture no longer
  points at it). Today a context loss already ends in a rejoin on the web build; confirm that before turning K1 on for
  mid/high.
- **State sharing** (upstream's reason): SharedStateManager compares textures by image; a texture loaded after an
  identical one was uploaded no longer matches it, so the two are not shared (a second GL texture, more VRAM, no
  wasm cost). Watch the GL texture count in the A/B.
- **Late readers**: the texture atlas (before the visitor, fine), the OT3-1070 mip builder (in ImageManager, before
  upload, fine), terrain blend maps and the local map (not file-backed or set their own flag, untouched). Anything
  that reads `tex->getImage()` after the first draw (screenshots of a texture, Lua texture APIs) gets null.
- **Savings land late**: the ImageManager cache keeps its own ref to each osg::Image until `cache expiry delay`, so
  usedMb drops only after the cache expires, not at upload. Measure after a cell change plus the expiry delay.
- Proof: one A/B on the low tier (`?tier=low` with `?unrefimg=0` vs `=1`), same poses, `[mem] usedMb=` per pose,
  `[gpu] ... missing` = 0, no black textures in screenshots.

**K3+K4 exact diff (pass 194):** `~/opentes3-work/gfx-diffs-combined/K34-lowtier-caches.diff` (sha256 `ebd062822b6c`,
NOT applied; page + test only, no engine code, no rebake). The low tier (and only it) writes:

| setting (all in `openmw/files/settings-default.cfg`) | engine default | page today | low with K34 | honoured on web? | saving (*est.* unless stated) | source of the figure |
|---|---|---|---|---|---|---|
| `[Sound] buffer cache min` / `max` | 56 / 64 MB | not written | 16 / 24 MB | yes: `SoundBufferPool` (soundbuffer.cpp:45-48, evicts above max at :92-97) is the same code on web; the output is OpenAL via emscripten's `library_openal.js` | at most 40 MB *as the engine counts* (64-24); in JS it is **up to ~80 MB**, because `AL_SIZE` reports the 16-bit PCM size while emscripten keeps each buffer as a float32 Web Audio `AudioBuffer` (2x). 0 early in a session: the cache only reaches its cap after many distinct sounds | cap arithmetic from settings-default.cfg; the 2x is from emscripten's library_openal (AL_SIZE = length x bytesPerSample x channels, audio data in an AudioBuffer), **from memory, not re-read this pass**: confirm with `[mem] jsMb` in the A/B |
| `[Cells] preload cell cache min` / `max` | 12 / 20 | max 18 | 4 / 8 (min written so min <= max) | yes: scene.cpp:1349-1350 | **~0 by default**: the page already writes `preload doors = false` and `preload exterior grid = false` (fast travel is off by default), so the preloader rarely caches a cell; it matters only under `?preload=1` | code reading (page [Cells] block, scene.cpp) |
| `[Cells] preload instances` | true | not written | false | yes: scene.cpp:1351 -> cellpreloader.cpp:136 | ~0 by default for the same reason; with `?preload=1` it drops the cloned nodes and collision shapes per preloaded cell (settings-default.cfg: "higher memory usage proportional to the number of cells that are preloaded") | settings-default.cfg comment |
| `[Terrain] composite map resolution` | 512 | not written (`?compres=` only) | 256 (`?compres=N` still wins) | yes: renderingmanager.cpp:1362 -> QuadTreeWorld | **GPU memory, not wasm**: a composite map is an RGBA8 render target, 512^2 = 1 MiB (+1/3 with mips) -> 256^2 = 0.25 MiB, so ~0.75-1 MiB per composite chunk; *est.* 30-60 composite chunks inside low's 8192 view distance -> **~25-60 MB GPU** (and the browser GPU process's copy) | arithmetic; chunk count is a guess, count it with `?terraindiag=1` or an `omw_debug_*` counter |

- Opt-out for the A/B: `?lowcache=0` writes none of them on low (mid/high never write them). `?compres=N` wins over 256.
- **Look call (new):** 256-texel composite maps make the land from about one cell out blurrier than today's 512, which
  OT3-917 already calls blurry next to the layered land. On low only, but the maintainer should see a still first;
  dropping that one line keeps the rest of K34 (sound and preload are invisible).
- Honest total: K3 is the only sure saving on the wasm/JS side (up to ~80 MB JS late in a session); K4's preload lines
  are near zero on today's settings (insurance against `?preload=1` or a future threaded WorkQueue that turns preload
  back on); the composite map line saves GPU memory, not usedMb/jsMb, so the K5 watch will not see it.
- Test: `server/test/webgfxsettings.test.ts` "OT3-1654 (K3+K4)": each key exists in its settings-default.cfg section;
  low writes the values (MP and solo), min <= max; mid, high and `?tier=low&lowcache=0` write none of them and keep
  `preload cell cache max = 18`; `?compres=1024` wins. **Fails before** (1 fail), passes after; the old composite
  test now exempts low. Whole file + `lookab.test.ts` 42/42 on HEAD + K34 and on the 15-stack + K34; tsc rc 0.
- Apply: `git apply --check` clean on 172b860b6 alone and after the 15 diffs in stack-check.sh order (first draft put
  a `var` beside `__vd`, which rank2 moves; the final diff inlines the condition at its three uses, so it also follows
  rank2's iGPU tier cap).

**Priority order:** K1 (biggest, one line plus a flag, every tier benefits), then K5 so the next
measurement is honest, then K3+K4 together (page-only, one A/B), then K2 (look call). K6-K8 wait for a
mobile target.

**Measure first (same batch as OT3-1548/C1):** per pose `usedMb`, `jsMb`, the in-scene texture count
and bytes (an `omw_debug_*` counter in the test build), with K1 on/off, interior vs Balmora vs Vivec
exterior, on low and high. `perf-budget.md` then gets per-tier memory lines (pass 83 M1).

**Multiplayer note:** player puppets add their own texture and skeleton sets (the memory watch already
counts `puppets=`); K1 helps them as much as statics. Nothing here touches the sim peer, which already
skips image decoding (`imagemanager.cpp:141`).
