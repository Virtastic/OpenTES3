# WebGPU work plan after hotfix 15 (pass 316)

> **Rebuild (pass 328): partly obsolete, step 2.** Do not build W10 and W11 (lists per cell, shipped baseline). W8 stays; W14 is closed.
>
> **Status, pass 321 (2026-12-22). 9 of 16 items are built, none proven; most sit on agent branches.**
>
> | item | state |
> |---|---|
> | W1 key checker | OT3-1833 `4fab365a4` |
> | W2 missing keys | OT3-1800 `830fa798a` (on `OpenTES3`), OT3-1834 `bdf1fe178`, OT3-1835 `0f5d4b470` |
> | W3 bloom uniforms | done in OT3-1800: all six are `static = false` |
> | W4 arena clamp | OT3-1821 `3600b6f37` |
> | W5 out-of-memory ladder, W6 tab-kill marker | OT3-1822 `0f4685e74`, OT3-1732 `5991fc15e` |
> | **W7 ALLOW_HIGHDPI** | **no decision needed**: the flag made the page's device pixels grow by the DPR twice. Drop it with RESIZABLE, no softer look: [`canvas-size-one-owner.md`](canvas-size-one-owner.md) |
> | W9 prewarm list | OT3-1836 `975eb7863` |
> | W12 free texture copies | OT3-1653 `e2ed3cc1e`, off by default (`?wgunref=1`) |
> | W13 low tier to WebGL2 | answered: the live OOM lines were the 1.5 GiB request at boot, not WebGPU. No routing |
> | W15 start memory | OT3-1820 `a4473377b` (it was ranked P3 on wrong numbers) |
> | W16 split the WGSL | **drop**: the corpus costs 531 KB to download, not 2.9-4.9 MB (OT3-1865 `0680157ab`). It still holds 48.7 MB in the page's memory: packed since (OT3-1865, `wgsl-pack.mjs`), unproven |
> | open | W8 (s1715 GUI probe), W10, W11 (per-cell prewarm, shipped baseline), W14 (Firefox, maintainer); W2a is not needed once W2 is in |

OT3-1065, notes only. One ordered plan that replaces the open-item lists of passes 304-315. Read at head
`8c8539631` (2026-12-13). Hotfix 15 carries OT3-1787..1794; OT3-1799 (canvas clamp, `cf88d2e18`) and the
s1711-s1716 scenarios (`24b04d8b6`, written, not run) are on the branch too.

Rule (pass 310): WebGPU stability comes first, because a failure there means a blank world, not a worse look.

## 1. Done, so not on the list

| Item | Where it landed | Superseded note |
|---|---|---|
| wgsl-miss falls back to WebGL2 | OT3-1787 | coverage-gaps finding 7 |
| async pipelines, <= 2 sync per frame | OT3-1789 | readiness audit "sync pipelines" |
| boot prewarm (localStorage) | OT3-1792 | `webgpu-pipeline-prewarm-plan.md` (stale) |
| 16k texture limit | OT3-1790 | |
| telemetry parity (missModules etc.) | OT3-1793 | readiness audit telemetry finding |
| Options pins | OT3-1794 | coverage-gaps finding 1 |
| canvas clamp at the choke point (setter wrap to `__maxRenderPixels`, `[resize] clamped`) | OT3-1799 | pass 309 item 1, except the ALLOW_HIGHDPI decision (W7) |
| arenas by tier | pass 311: GPU buffers, no wasm saving | moved to P3, off this plan |

## 2. Open items, deduplicated

Effort is a rough estimate for one agent. "Rebake" means an engine bake (C++, page, VFS or WGSL in `openmw.data`).

| Id | Item | Source passes | Effort | Rebake | Depends on | Proof | Decision? |
|---|---|---|---|---|---|---|---|
| W1 | **Key-coverage checker**: `keycheck.mjs` + `server/test/webgpu-keycheck.test.ts` with a shrink-only allow list (draft: 71 sets, 52 missing) | 313 (305/306/307 inputs) | 1-1.5 d | no (node test) | none | the test is green with the allow list; every W2 key removes an allow entry | no |
| W2 | **Missing keys batch**: flora blend+test GEQUAL, env@unit3, glow@unit1, renumber the hand list's unit-0 glow/env, particle/dark/additive VFX keys (Frost/Lightning Shield, Alteration/Mysticism area), G1-G9 generated-normal stationary keys, doll FORCE_OPAQUE + enchant | 305, 306, 307, 312 | 1-2 d + ~0.7-0.95 MB br WGSL | yes (WGSL) | W1 (W1 tells you when the list is complete) | s1716 per view `missModules=0`, no `wgsl-miss`; s1280 revisit poses (no vanish) | no |
| W2a | **Interim genNormals guard on WebGPU** (`pbr312-wgpu-gennormals-guard.diff`, `?wggen=1` lifts it), only if hotfix 15 reaches WebGPU clients before W2 | 312 | ready | yes (page) | none; removed by W2 | s1280 WebGPU revisit: objects stay drawn | light: WebGPU loses generated normals until W2 |
| W3 | **Bloom uniforms `static = false`** (six `uniform_float` in `bloomlinear.omwfx`), so a HUD edit no longer misses and drops the chain | 307 | 1 h | yes (VFS) | none | s1010 plus a HUD bloom edit: chain stays, no miss | no |
| W4 | **Clamp arena max to `min(256 MiB, maxBufferSize)`** | 309, 311 | trivial | yes | none | unit/static check; `[gpu] limits:` line on a small-limit adapter | no |
| W5 | **RT OOM step-down**: `rt::begin/end` scopes at 5 sites, poisoned-target skip, ladder R1-R10, `omwRtChooseRung` + rtoom.test.ts, `rtOom=` telemetry, never sticky, rung kept 3 days per adapter | 309 item 2, 314 | 1.5-2 d | yes | OT3-1787 path for R10 | rtoom.test.ts (7 cases); forced-OOM harness hook (TEST_HOOKS): steps to R1.., world keeps drawing, no device-loss count | yes: R8 (HDR off, reload) and R10 (WebGL2 for the tab) drop approved look features automatically |
| W6 | **Boot-pending tab-kill marker** (one pending = start at R4+R2, two = WebGL2 this session) | 309 item 3, 314 (same thing; merged) | 0.5 d | page only | W5 for the rung start | page test; s1714-style two-boot run with a killed first boot | no |
| W7 | **ALLOW_HIGHDPI decision**: `engine.cpp:786` asks SDL for hi-DPI, so the backend sizes the canvas CSS x DPR; OT3-1799 now clamps the result. Options: keep the flag + clamp (sharp on DPR 2 laptops, clamp bites only on huge screens), or drop the flag (CSS-pixel render, softer, far less GPU memory) | 309 item 1, OT3-1799 | 1 line | yes (C++) | none | s1712: `[resize] clamped` or no clamp, `draws > 200`, no validation error | **yes** (look vs memory) |
| W8 | **s1715 GUI probe**: a TEST_HOOKS hook that reads the Options rows' disabled state and the Lighting reset values, so s1715's two NOT ASSERTED notes become assertions | 308, s1715 | 0.5 d | yes (test bake only) | none | s1715 asserts rows disabled on WebGPU, reset = max lights 32, per-pixel on, clamp off | no |
| W9 | **Prewarm list fixes** (OT3-1792 G3/G4/G5): key the list by a WGSL hash instead of `__ENGINE_VER`, clean old keys, v2 format with LRU bounds (256 entries), target filter, share one priority limiter with OT3-1789 | 315 | 0.5-1 d | yes (page + small C++) | none | host test for the v2 format; s1714 boot 2 `done==total failed 0` across a version change of the engine with the same WGSL | no |
| W10 | **Per-cell prewarm**: weak `omw_wgpu_cell_begin(tag)` before the scene.cpp ScopedLoads, used-key recording per tag, per-load hold rules + 10 s session budget, `pw=` telemetry | 315 | 1.5-2 d | yes | W9; s1714 data from the hotfix 15/16 bake | s1718 (new): second visit to a cell has fewer deferred draws | no |
| W11 | **Shipped per-tier prewarm baseline** (`wgsl/prewarm-baseline.txt` from a harness tour, s1717, stamped by WGSL hash, verify WARN only) | 315 | 1 d + a tour run | yes | W9 (hash), W2 (keys final), W10 (format) | s1714 phase 0 (cold) shows prewarm work on the first boot | no |
| W12 | **K1 for WebGPU**: release decoded `osg::Image` bytes after the WebGPU upload (bridge hook, refcount/variance guards, reload-from-VFS branch, `?wgunref=`) | 309 item 4, 311 | 1-2 d | yes | none (touches the bridge: land apart from W2) | `[mem]` wasm heap down 80-200 MB on the s1280 tour; reload counter low; no missing textures | no |
| W13 | **Read the four live `[mem] oom` lines**; if they cluster on low tier, route low-tier WebGPU to WebGL2 by config | 309 item 5 | config | no | none | the live telemetry itself | **yes** (config change on live) |
| W14 | **Firefox out of `webgpuFor`** until a Firefox proof exists (closed by live evidence, see the last table) | 304 | config | no | none | live `/worlds` renderer block | **yes** (config) |
| W15 | **Low-tier `INITIAL_MEMORY` 1 GiB** | 309 item 7 | 1 d + measure | relink | W12 (measure after) | low-tier boot heap and `[mem]` lines | no |
| W16 | **WGSL split by family / tier** (objects+terrain+sky at boot, rest lazy; low-tier pack without HDR/PBR/bloom) | 309 item 6, 304 | 2-3 d | yes + bake tool | W2 (list final), W9/W11 (prewarm must know the family) | WebGPU download size down; s1010-s1013 + s1716 still `missModules=0` | no |

## 3. Bundles (each provable in one bake)

### Hotfix 16: stability (with the already planned hotfix 16 look stack, rounds 3-5)

Order of commits: W1 -> W2 (drop W2a if W2 lands) -> W3 -> W4 -> W9 -> W5 -> W6 -> W8, plus W7 once the
maintainer decides. W13 and W14 are config, separate from the bake, and can happen any time on the maintainer's word.

- Before the bake: W1 green (allow list empty for the W2 keys), page tests, rtoom.test.ts, Lua runner,
  `SYN_CLANG=1 syn-hooks.sh` on the C++ (W5, W7, W8, W9 hook).
- One engine bake (TEST_HOOKS=1) + peer.
- One sweep, 1 lane on the Arc, no retry: `SCENARIOS="s1000 s1001 s1002 s1010 s1011 s1012 s1013 s1280 s1711
  s1712 s1714 s1715 s1716"` plus the forced-OOM scenario for W5 (s1999, with W4, W6 and the small-machine start; s2000 has the kept draws, the nearest-key fallback and `?wgunref=1`) and the HUD-bloom check for W3.
- Gate: `missModules=0` on every view, no `wgsl-miss`, s1715 fully asserted, rung steps logged with the world
  still drawing.
- Effort: about 5-7 agent days, in 3 parallel lanes (keys W1/W2/W3; memory W4/W5/W6; prewarm and probe W9/W8).

### Hotfix 17: memory and loading

Order: W12 -> W10 -> W11 -> W15 -> W16 (W16 can slip to hotfix 18 alone; it is the biggest).

- Needs from hotfix 16: s1714 data with the v2 list (W9) to tune W10's hold rules; final keys (W2) for W11 and W16.
- One bake, then s1714, s1717 (tour, records the baseline: the baseline file is committed and needs a
  **second** bake, so run W11's tour on the hotfix 16 images and commit the file before the hotfix 17 bake),
  s1718, s1280 with `[mem]` reads, s1010-s1013 + s1716 for the split.
- Effort: about 6-9 agent days.

## 4. Maintainer decisions needed

| Item | Question | Recommendation |
|---|---|---|
| W7 | Keep SDL hi-DPI (sharper on DPR 2, clamped by OT3-1799) or drop it (CSS-pixel render)? | keep the flag; the clamp already bounds memory, and W5 handles the rest |
| W5 | May the OOM ladder turn off HDR (R8, with a reload) and fall back to WebGL2 for the tab (R10) without asking? | yes: a blank world is worse, and nothing is sticky |
| W2a | WebGPU without generated normals until W2 lands, only if hotfix 15 ships to WebGPU first | yes, as an interim |
| W13 | Route low-tier WebGPU to WebGL2 if the live OOM lines cluster there | decide after reading the four lines |
| W14 | Take Firefox off WebGPU by config until it has a proof. **Live evidence since (2026-12-10 to 12-22): not needed.** 82 Firefox sessions chose WebGPU, the 32 that got as far as the engine all had a device and a first frame (the rest left during the download), none lost it, and none logged a refused shader or pipeline; one bare "Validation Error" on an AMD R9 200. The harness still drives Chrome only | no |

## 5. Not on this plan

PBR-lite itself (already on by default since `d683b2b17`, no new keys), the round 3-5 look items
(`hotfix16-plan.md`), arenas by tier (P3), water sky-only RTT (pass 310 top-5 item 5, a look/perf item; it
is rung R5 of W5 already).
