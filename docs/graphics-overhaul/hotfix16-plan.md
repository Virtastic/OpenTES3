# Hotfix 16 plan: round 3 (rows 39-43), round 4 (46, 47) and the grass default (OT3-1065, pass 295, updated pass 298)

Notes only. Nothing here is baked, swept or deployed by this note. Diffs live in
`~/opentes3-work/gfx-diffs-combined/` (outside the repo).

## 1. Pre-flight finding: the `-D__EMSCRIPTEN__` syn-hooks failure on head (pass 294) is the stub, not the code

Pass 294 saw `renderingmanager.cpp` fail syn-hooks under `-D__EMSCRIPTEN__` on head, near line 860. Verdict: **no build
defect, no fix diff needed** (so no `emasm-860.diff`).

- Line 855-858 is a `MAIN_THREAD_ASYNC_EM_ASM` (OT3-1157, `a7b8918b1`, `globalThis.__omwGenMaps`). It has 4 args
  (`$0..$3`, under the 16 limit), and the object literal's commas sit inside `({ ... })`, so the preprocessor sees exactly
  one code argument plus four values. `server/test/emasm-args.test.ts` already scans `MAIN_THREAD_(ASYNC_)?EM_ASM` bodies
  for both `$N > 15` and bare commas, and passes 4/0 on head. Adding a case would duplicate what it already covers.
- The host stub (`~/opentes3-work/syn-inc/stub/emscripten.h`) defined `EM_ASM`, `EM_ASM_INT`, `EM_ASM_DOUBLE` only. With
  `MAIN_THREAD_ASYNC_EM_ASM` undefined, g++ parsed the call as a function call and the JS body as C++
  ("`x` was not declared"); a minimal repro gives the same error. The next gap was `emscripten_run_script` (line 1736).
- **Stub fixed (pass 295, outside the repo):** both stub headers (and `gfx-diffs-combined/emstub/emscripten.h`) now also
  define `MAIN_THREAD_EM_ASM`, `MAIN_THREAD_ASYNC_EM_ASM`, `MAIN_THREAD_EM_ASM_INT/_DOUBLE`, `EM_ASM_PTR` and declare
  `emscripten_run_script{,_int,_string}`. `renderingmanager.cpp` is now ok in all three modes.
- **syn-hooks.sh** takes extra modes from the env: `SYN_EXTRA_MODES="-D__EMSCRIPTEN__" syn-hooks.sh <tree> <files>`.
- **Stub instructions:** when a `-D__EMSCRIPTEN__` FAIL names a JS identifier or an `emscripten_*` symbol as undeclared,
  it is a stub gap: add the macro as `((void)0)` / `0` or the `extern "C"` declaration to both stub headers and rerun. It is
  a real defect only when `emasm-args.test.ts` fails (`$16+` or a bare comma, the OT3-1340 / `8093645c3` class) or the
  error names a C++ symbol. The real build is the bake; the stub only catches C++ errors in `#ifdef __EMSCRIPTEN__` code.

## 2. Contents

Apply order (each `git apply --check` clean stacked, pass 294): r3-39 -> r3-40 -> r3-41 -> r3-42 -> r3-43, then the carry-overs.

| order | item | diff | rebake | off switch |
|---|---|---|---|---|
| 1 | 39 distant land on high | `r3-39-distantland.diff` | page only | `?distland=0`, `[fx] off distland` |
| 2 | 40 wind sway (+ shadow caster) | `r3-40-wind.diff` | engine | `?wind=0`, `[fx] off wind` |
| 3 | 41 shore tint (`waterLook.w`) | `r3-41-shore.diff` | engine | `?shore=0`, `[fx] off shore` |
| 4 | 42 procedural stars | `r3-42-stars.diff` | engine | `?stars=0`, `[fx] off stars` |
| 5 | 43 SMAA in edgeaa's slot | `r3-43-smaa.diff` | engine (omwfx in openmw.data) | `?smaa=0`, `[fx] off smaa` |
| 8 | 46 sun contact shadows (round 4, pass 297) | `r4-46-contactshadows.diff` | engine (omwfx in openmw.data + C++) | `?contact=0`, `[fx] off contact` |
| 9 | 47 interior shafts on mid (round 4, pass 297) | `r4-47-shafts-mid.diff` | engine (omwfx in openmw.data + C++) | `?shafts=0`, `[fx] off shafts` |
| 10 | grass on by default (mid/high, discrete) **decision**, after the hotfix 15 trial (s989 `?grass=1` A/B, 0 `wgsl miss`, stills) | page default flip (code ships OFF in 15) | page only | `?grass=0` |
| 11 | 50 lamp ambient wrap (round 5, pass 303) | `r5-50-lampamb.diff` | engine (C++) | `?lampamb=0`, `[fx] off lampamb` |
| 12 | 51 `?lightquad` bulb-form fix (QA switch only) | `r5-51-lightquad-fix.diff` | page only | no query = no line |
| 13 | 52 actor shadow aimed from the lamps | `r5-52-actorshadow-lamps.diff` | engine (C++) | `?lampshadow=0`, `[fx] off lampshadow` |

**Pass 297 rebase note:** head `216774677` moved under the round-3 stack (`9afa7d468` added `web stable light sets` beside
the lines r3-40 and r3-42 extend in `shaders.hpp` and `settings-default.cfg`), so r3-40 and r3-42 no longer apply as
they stand (r3-39, 41, 43 still do). The conflict is two pure additions; the resolved stack is
`r3-stack-rebased-216774677.diff` (all five round-3 diffs as one). Apply order on `216774677`: that file -> r4-46 -> r4-47
(each `git apply` rc 0; result byte-identical to the scratch tree). Rows 46/47 stack on it, after r3-43; SW2/skin are
independent of them. Also: `r3-39-distantland.diff` carries the two `smaa.omwfx` files that belong to r3-43 (so 43 alone
lacks them): harmless in the stack, but split them if 39 ever ships without 43.

**Pass 298: SW2 (row 25, `876bad92d`) and skin (row 38, `2107d6268`) landed for hotfix 15, so they are out of this plan.** Old text: rows 6-7 were round-2 work that did not land (rank2-all landed as `3cf6baf4a`, so SW2's precondition holds). Both add 0
WebGPU permutations (pass 279). They join hotfix 16 only if round 2's landing has not taken them; re-run `git apply --check`
on the head of the day for the whole stack before the bake, and drop either one rather than hold the round-3 rows
("ship what is ready"). Gate for the C++ files: syn-hooks in 4 modes (`SYN_EXTRA_MODES="-D__EMSCRIPTEN__"`, with and
without hooks), `emasm-args.test.ts`, scene keys 195 unchanged, smaa WGSL validates.

## 3. Proof window additions (1 lane, `HARNESS_LANES=1`, GPU; both renderers)

On top of the hotfix 15 window (`hotfix15-proof-window.md`), one bake:

| look call | scenario | what to read | A/B |
|---|---|---|---|
| 39 distant land | s994 far shore, s992 crossing | draw calls +<=10%, memory +<=60 MB, p95 not worse | `?distland=0` |
| 40 wind | s1280 Ascadian Isles grove + Bitter Coast stills, s989 mid/high | treetop amplitude (8 units) and banner pivot look right; shadows sway with the caster (no swim); cost <= +0.15 mid / +0.25 high ms | `?wind=0` |
| 41 shore | s990 Seyda Neen + **Bitter Coast** stills, s989 coast | Seyda Neen shallows turquoise, Bitter Coast stays murky, no double tint with uwcolor/foam | `?shore=0` |
| 42 stars | s990 clear night + overcast night | star density call (not a noisy sky), hidden under clouds | `?stars=0` |
| 43 SMAA vs edgeaa | s990 rooftop/fence edge stills, s989 high | boot log `[pp] anti-aliasing pass smaa`; edges vs the edgeaa still on the same bake; <= +0.3 ms | `?smaa=0` (falls back to edgeaa) |
| 6 SW2 | s993 turn/walk/stand, s1280 0-14 m band | not worse than `&shadowpcf=0` | `?shadowpcf=0` |
| 46 contact shadows | s990 **noon** Seyda Neen dock actors (feet) + Ascadian Isles rocks on grass, both renderers, mid and high | feet and rocks sit on the ground; no dark halo at silhouettes against far terrain; off indoors and at night; boot log `[pp] contact shadows on`; <= +0.3 mid / +0.5 high ms (s989) | `?contact=0` |
| 47 interior shafts (mid) | s990 windowed interior by day on **mid** (Vivec canton, Ald-ruhn manor) + a Mournhold glass interior; s989 mid indoors | shafts from the panes, no whitened room under Mournhold glass (wash guard), nothing at night or outdoors; boot log `[pp] interior shafts on` on mid, `off` on high (godrays); <= +0.6 ms mid indoors | `?shafts=0` |
| 50 lamp ambient | s1280 night interiors (Vivec Waistworks, Balmora Mages Guild, Arkngthand) + s992 interior, mid and high, both renderers | corners take the nearest lamp's hue; no wall at 255; corners within 3 levels of base; low unchanged; boot settings carry `web lamp ambient = 0.12` (mid/high) | `?lampamb=0` |
| 51 lightquad | same s1280 night interiors | `&lightquad=A` and `&lightquad=B` against base: no sconce burn-out, inverse-square pools; a look call only | base (no query) |
| 52 lamp shadow | same s1280 night interiors with an NPC beside a brazier/lamp, plus a walk past two lamps | NPC shadow falls away from the lamp; no visible swing when walking between lamps (0.5 s smoothing); 0 extra passes (s989 draw count equal) | `?lampshadow=0` |

Estimated extra wall time (pass 297: about +30 min for rows 46-47): about 2 h 30 min on 1 lane (A/B legs share boots where the scenario allows). Every leg also checks
the served `[fx] off <name>` kill line for its row.

## 4. Pass 298: re-check on today's head (`326459c9b`), `git apply --check` only

`r3-stack-rebased-216774677.diff` (37 files) **no longer applies**: 9 files fail (`deploy/config.playtest.example.toml`,
`renderingmanager.cpp`, `settings/categories/shaders.hpp`, `settings-default.cfg`, `play/index.html`, `server/src/config.ts`,
`fx-killlist.test.ts`, `fx-telemetry.test.ts`, `gpu-class.test.ts`). Cause: round 2 (`d683b2b17` .. `0be7c78b3`) and the grass
landing add lines beside the same TIER table, `[fx]` names and settings blocks. All expected to be adjacent additions, as in
pass 297. Rebase it (and then r4-46/47) on the head the coordinator bakes hotfix 15 from, once the grass commit and the
merge conflicts in the main checkout are settled; do not rebase onto a moving head. Nothing applied, nothing built.

## 5. Pass 299: the single stack on the hotfix 15 head (`d3654e47b`)

**One file to apply:** `~/opentes3-work/gfx-diffs-combined/hf16-stack-d3654e47b.diff` (42 files): r3-39 -> 40 -> 41 -> 42
-> 43 -> r4-46 -> r4-47, plus three rebase fixups. `git apply --check` on `d3654e47b`: **rc 0**. Per-item rebased diffs
(apply in order, each on the previous; for review only): `hf16-39-distantland`, `hf16-40-wind`, `hf16-41-shore`,
`hf16-42-stars`, `hf16-43-smaa`, `hf16-46-contactshadows`, `hf16-47-shafts-mid`, `hf16-99-rebase-fixups` (`.diff`).
The old `r3-*`/`r4-*` diffs and `r3-stack-rebased-216774677.diff` are kept unchanged.

- Both `smaa.omwfx` files moved from item 39 to item 43.
- Every `[fx]` name list (config.ts `FX_EFFECTS`, page `OMW_FX_EFFECTS`, the toml comment, the configcheck `why`) has all
  of round 2 (pbr, gennormals, bloom, vd24k), grass, and distland, wind, shore, stars, smaa, contact, shafts.
- Fixups: the configcheck `why` lacked round 2's pbr/gennormals/bloom/vd24k on head (added); the page telemetry comment
  lists the new names; `gpu-class.test.ts` (the full-tier iGPU case from round 2) now expects `contact: false, distland: false`.
- TIER rows: round 2's `skin`, `shadowPcf`, `bloom`, high `vd: '24576'` kept; `distland`, `wind`, `contact` added.
  **Look call:** r3-39 was drafted for high at vd 16384; it now meets high's 24576 (object paging min size 0.003, lod
  factor 1.5, composite 1024 at the longer reach). Watch memory and s989 cost in the proof; `?distland=0` is the cut.
- Interior shafts' `__shafts` block sits right after `__godrays` (round 2 moved the actors comment it was anchored on).

Checks on a scratch archive of `d3654e47b` with the stack applied (no docker, no harness, no bake):
- Server tests via capped.sh (configcheck, configcheck-production, contactshafts, edgeaa, fx-killlist, fx-telemetry,
  godrays, gpu-class, lookab, omwfx-fxc, waterlook, webgpu-wgsl): 177 tests, 167 pass, 0 fail, 10 skip without the host
  shader tools; **with `deps` + `.tools` linked in (so the WebGPU corpus tests run): 1 FAIL**, `webgpu-wgsl` "OT3-248: every
  ShaderManager source of a WebGPU world capture has the hash permutations.mjs gives it": `compatibility/shadowcasting.vert`
  and many `compatibility/objects.vert` permutations differ. Same test on bare `d3654e47b`: pass. Cause: r3-40 wind sway
  edits objects.vert and shadowcasting.vert, and the checked-in world capture holds the old sources' hashes. The corpus
  test (every permutation expands, translates, validates) **passes** with the stack. Earlier passes ran without the tools,
  so the test was skipped and this was not seen. **Before the bake:** refresh the capture (or its expected hashes) as part
  of item 40, or the peer image's `npm test` fails. Not fixed here (needs a WebGPU world capture, i.e. a run). tsc --noEmit ok.
- syn-hooks 3 modes (plain, TEST_HOOKS, `-D__EMSCRIPTEN__`) on the 11 changed C++ files: **33/33 ok**.
- `node --check` on the 6 inline scripts of the stacked index.html: all ok.
- `r3-perm-check.mjs` (`d3654e47b` vs stack): **scene key list identical (211 keys, 840 scene sources both)**; omwfx keys
  26 -> 36 (smaa 3, contact 3, shafts 4); the 26 new sources through `translate` (glslang -> SPIR-V -> naga): **26/26 ok,
  0 fxc hits**.

## 6. Pass 300: stack r2 (capture fixture refreshed, rebased on `c5739c517`)

**One file to apply now:** `~/opentes3-work/gfx-diffs-combined/hf16-stack-r2.diff` (43 files). `git apply --check` on
`c5739c517`: **rc 0**. The pass-299 stack no longer applied: `7eac273e8` (hotfix 15 suite fix) put `vd` first in every
TIER row (farshore's s994 parser needs it). r2 keeps `vd` first and puts the new keys right after it:
`low: { vd, wind: false, ... }`, `mid: { vd, wind: true, ... }`, `high: { vd, wind: true, distland: true, ... }`.

- New item `hf16-98-fixture.diff`: `capture-hashes-2026-11-24.json` gets 7 recomputed entries, marked like 8be17efb2 /
  313f562d7 (`recomputed: "<why>: (was <old>); hash from permutations.mjs"`, plus a sentence in `note`):
  r3-40 wind changes `shadowcasting.vert` and 4 `objects.vert` permutations; r3-42 stars also changes `sky.vert` and
  `sky.frag` (pass 299 missed these because the test stopped at the first assert). Each new hash is the host
  expansion of the same key at the same global-define variant as the old captured hash (the old tree expanded beside it).
- **Green run** on a scratch copy with the stack applied and `deps` + `wasm-build/webgpu/.tools` linked from the main
  checkout: `webgpu-wgsl` **40 tests, 38 pass, 0 fail, 2 skip** (both need run output only: the browser-captured
  corpus and the local `wgsl/out` bake; nothing skipped for missing tools; OT3-248 capture-hash test passes).
  The other 13 stack test files (configcheck, configcheck-production, contactshafts, edgeaa, fx-killlist,
  fx-telemetry, godrays, gpu-class, lookab, omwfx-fxc, waterlook, farshore, proceduralgroundcover): **148/148 pass**.
  `tsc --noEmit` ok. C++ unchanged from pass 299 (syn-hooks 33/33 still holds).

## 7. Pass 303: round 5 rows 50-52 (approved for hotfix 16), stacked after `hf16-stack-r2.diff`

Apply order: `hf16-stack-r2.diff` -> `r5-50-lampamb.diff` -> `r5-51-lightquad-fix.diff` -> `r5-52-actorshadow-lamps.diff`
(all in `~/opentes3-work/gfx-diffs-combined/`). Checks on a scratch archive of `54395d493` (no docker, no harness, no bake):
- `git apply --check` then apply, in order: **rc 0 for all four**.
- syn-hooks `SYN_CLANG=1 SYN_EXTRA_MODES="-D__EMSCRIPTEN__"` on the 5 changed C++ files (lightutil.cpp, lightmanager.hpp,
  shaders.hpp, renderingmanager.cpp/.hpp): **30/30 ok** (g++ and clang, plain / TEST_HOOKS / `__EMSCRIPTEN__`).
- `node --check` on the 6 inline scripts of the stacked index.html: 6/6 ok.
- Server tests via capped.sh (fx-killlist, fx-telemetry, gpu-class, lookab, lookswitches, configcheck,
  configcheck-production, contactshafts): **70 pass, 0 fail**, 34 skip (wasm-build/ parts not in the scratch copy). `tsc --noEmit` ok.
- `r3-perm-check.mjs`, stack-r2 vs stack-r2 + r5: **211 scene keys identical, 840 scene sources, 36 omwfx keys, all source
  hashes identical** (no shader file changes: 0 WebGPU permutations, no capture refresh).
- Engine defaults are off (`web lamp ambient = 0.0`, `web lamp shadow = false`); only the page turns them on (mid/high).
  Kill-list names `lampamb`, `lampshadow` added to config.ts `FX_EFFECTS`, the page list, the toml comment and the configcheck `why`.

### Pass 320 (2026-12-22): `hf16-stack-r2.diff` corrected in place, two server tests it broke

- **Cause: the r3-39 part (distant land, `hf16-39-distantland`).** Replayed component by component on `d3654e47b`: both tests
  fail from the first diff on, no later diff adds one. The page behaviour is the approved one (row 39); two tests were stale:
  - `webgfxsettings.test.ts` 'composite-map A/B knobs write nothing by default': high now writes `composite map resolution
    = 1024`. The test expects 1024 on high, nothing with `?tier=high&distland=0`, and nothing on low and mid.
  - `webgpu-accept-sky.test.ts` 'OT3-251: s1002 turns the camera ...': its regex pins the start of the `high:` tier line, where
    r3-39/40 insert `wind: true, distland: true`. The regex now includes them; the shadow values it guards are unchanged.
- **Fix:** both test edits are in `~/opentes3-work/gfx-diffs-combined/hf16-stack-r2.diff` (45 files, was 43); the old file is
  `hf16-stack-r2.diff.bak`. Every other file's added and removed lines are identical to the .bak: no page, engine or shader change, so
  the earlier syn-hooks and perm-check results still hold. The per-item `hf16-39..99` diffs (review only) are not updated.
- **Apply order unchanged** (r2, r5-50, r5-51, r5-52): all four apply on `5c64fa402`.
- **Page/graphics server tests on the full stack, `5c64fa402`** (204 files: every test naming index.html or `play`, plus
  webgpu*, webgfx*, fx-*, configcheck* and the like): 1425 tests, **1299 pass, 1 fail, 125 skip**; `tsc --noEmit` ok.
  The one failure is on the head without the stack too: `icu-once.test.ts` 'the post-link guards', whose fake openmw.js lacks the
  `omwPlaying` symbol that link-openmw.sh requires since OT3-1502.
- **Whole server suite, `351078be5`:** stack 5588 pass / 2 fail; bare head 5581 pass / 3 fail. The stack adds no failure. Both of the
  stack's failures are on the bare head: icu-once and 'OT3-1010: no harness scenario waits for an interior ...'. The bare head's third,
  'OT3-322: a flood of bucket keys ...', failed only there, with both suites running at once (likely load, not re-run).

## 8. Pass 322: the one order that applies (replaces section 7's lists)

All in `~/opentes3-work/gfx-diffs-combined/`. Applied in this order without a reject on `835f00fd7`, `31a0a184f`, `0bc4bf81a`,
`1fa7bff42` and `03ed43bc2` (ot3-fan-hf15scen, 2026-12-22, which now holds both WebGPU branches). `hf15-canvas-one-owner` and `hf15-s1712-r2` have landed (`16ec9873a`,
`7f720f7fd`). Older versions of these files no longer apply or fail a test: do not use them.

| # | file | why it is new | alone, after 0 |
|---|---|---|---|
| 0 | `hf16-0-head-tests.diff` | **the branch itself fails three tests**: `?startmem=` and `?wgunref=` are not classified in `keycheck.json` (2 tests), and `MouseEvent` is missing from `pagescope.test.ts`. Also puts the switch list one name a line, so the drafts do not collide on it | - |
| 1 | `v1-voice-no-block-r2.diff` | finished, and ported to finding 666's streaming code | yes |
| 2 | `v2-music-no-block.diff` | new | needs 1 |
| 3 | `g1-gpu-time.diff` | new | yes |
| 4 | `hf16-stack-r3.diff` | the tier lines moved | yes |
| 5 | `r5-50-lampamb-r2.diff` | classifies its switch | needs 4 |
| 6 | `r5-51-lightquad-fix-r2.diff` | line numbers only | yes |
| 7 | `r5-52-actorshadow-lamps-r2.diff` | classifies its switch | needs 5 |
| 8 | `r6-sea-wind-r2.diff` | classifies its switch | needs 7 |
| 9 | `r6-grass-tint-r2.diff` | broke two tests (a comment, the define list) | yes |
| 10 | `t012-travel-prefetch-r3.diff` | broke `crosstelemetry.test.ts` | yes |
| 11 | `look-OT3-1672-r2.diff` | classifies its switch | needs 5 |
| 12 | `low-interiors.diff` | new: [`low-tier-looks.md`](low-tier-looks.md) | needs 5, 11 |
| 13 | `r7-moon-light.diff` | new: [`night-light-from-masser.md`](night-light-from-masser.md) | needs 8 |

"Needs" is what the file was tried with; only 0 and full order are tested as a whole. 0, 1, 2, 3 and 10 change no look.

**Checks.** 423 server test files that read the page, the engine or the WebGPU sources, with all fourteen drafts on `0bc4bf81a`: 2472 tests,
2282 pass, 185 skipped, 5 fail. None of the five is from a draft. Three fail on the bare branch too (`1fa7bff42`): `interiorrooms.test.ts` (OT3-875)
and `s1690plan.test.ts` look for older source text, and `playtest-mq.test.ts` (s996 plan) expects a gold credit that is not paid. The other
two (`normalgen`, `admin-redesign`) ran 30-40 s on a machine at load 111 and pass when run again. `tsc` is clean, and the key checker passes
on `1fa7bff42` with the full stack. On `03ed43bc2` the streaming, WebGPU, voice and light tests pass with the full stack (139 tests; the two failures
are `s1690plan` and `playtest-mq` again, OT3-875 is fixed there). None of this has been baked or seen in a browser.
