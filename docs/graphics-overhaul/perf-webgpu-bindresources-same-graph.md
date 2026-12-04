# WebGPU: bindResources asks for every uniform again on the 63% of draws that share the previous draw's state

Pass 48 (2026-12-04). This note is run-free. It uses the Dec 1 frame profiles
(`~/opentes3-work/logs/wg10-2-webgpu-sky/webgpu-*.cpuprofile` and `*.profile.json`'s `perf` counters), with wasm
names from `wgbeat10`'s `openmw.js.symbols`, and `wasm-build/webgpu/wgpu_scene.cpp` and
`osg/osg_wgpu_bridge.cpp`. Priority **P2** for BR1. WebGPU only.

## What we have now

| per frame | webgpu street | webgpu east-up |
|---|---|---|
| `Scene::Impl::bindResources`, self (ms) | 1.70 | 2.42 |
| bindResources, incl (ms) | 3.35 | 4.56 |
| of which `StateInputs::uniformsId` (the batched asks) | 0.58 | 0.77 |
| of which `StateInputs::builtin` | 0.42 | 0.62 |
| of which `StateInputs::texture` | 0.33 | 0.46 |
| `bindMs` (the bridge's own timer, street) | 4.25 | — |
| leaves / draws | 1,731 / 1,815 | — |
| **leaves under the previous leaf's StateGraph (`sameGraph`)** | **1,099 (63%)** | — |
| of which the same drawable again (`sameMesh`) | 125 | — |
| uniform lookups / found unchanged (`same`) / kept tokens (`kept`) | 57,518 / 43,970 / 48,688 | — |
| bind groups from the program memo (`bgMemo`) / texture groups from the memo (`texMemo`) | 1,821 / 1,811 | — |

- **Almost every draw already hits a memo:** the bind group, the texture group, and three quarters of the asks
  find the same token. That is the result of OT3-1023/1025/1029. What is left is the cost of *checking*: about
  32 asks per draw through `uniformsId`, the sparse-batch loop, `noteIdent` and `BlockSliceCache::find`, the
  dynamic-offset and key vectors, and the texture group's unit asks, done for every draw.
- **63% of leaves draw under the same StateGraph as the previous leaf** (the counter OT3-1029 round 9 added,
  `gSameGraphLeaves`). For those, `WgRenderLeaf::render` already skips `applyFast` (OSG applies nothing). Only
  the builtin matrices (model-view, MVP, normal) differ, and they go through the `direct` path
  (`drawBlocksDirect` = 1,726). Yet `bindResources` still asks for every other block's uniforms and every texture
  unit again, finds them unchanged, and binds the same groups.
- The profile cannot split the self time further: Chrome's `positionTicks` for wasm functions are all at line 1.
  The counters above are the attribution.

## The improvement

- **BR1 (P2): a same-state fast path in `bindResources`.**
  - When the draw's program is the previous draw's, the bridge says the leaf is under the same StateGraph with
    nothing applied in between (`!needApply`, no direct uniform `apply` since, the same texture generation
    `texGen` and `bindGroupEpoch`), and the frame's ring has not chained a new buffer, then:
    - keep every group's bind group and dynamic offsets from the previous draw;
    - redo only the `plan.matrices` block (the direct path) and its ring slice;
    - skip `uniformsId`, `builtin` and `texture` asks for the other blocks and the texture groups.
  - This is the same assumption OSG and the GL path already make: under the same StateGraph, GL re-sends no
    uniform either. A drawable that sets uniforms in its own `drawImplementation` (`RipplesSurface`,
    `CompositeMapRenderer`, post passes) goes through the bridge's direct `apply` and so clears the flag.
  - The miss accounting (`noteMiss`, `unusedDraws`, `flushTextureNotes`) must count the skipped draws as the full
    path would. Keep it per run: add the run's draw count once.
  - Expected: most of bindResources' work for 63% of draws. **About 1.5-2.5 ms a frame** of the 3.3-4.6 ms.
  - Effort: 2-3 days. The osg-bench block sum (`OMW_WGPU_BLOCK_SUM`, `gBlockSum`: what each draw's shaders read
    from each block, folded in draw order) is the parity check and must be bit-identical with and without BR1.
    Host tests beside `test/wg_keep_test.cpp`. Rebake: the engine (WebGPU build).
- **BR2 (P3): attribute the rest.** After BR1, if self time is still over 1 ms, add TEST_HOOKS counters for the
  sparse loop, `noteIdent`/`BlockSliceCache::find` and key building, or profile a build with
  `__attribute__((noinline))` on those parts, to find what is left.
- Note: `bindMs` (4.25 ms) is higher than the profile's inclusive time because it includes OT3-1023's sampled
  timers themselves (`perf-webgpu-draw-timers-in-production.md`, OT3-1503).

## Measurement plan

1. Add a counter for draws that took the fast path. On the Dec 1 street view it should be about `sameGraph`
   (1,099).
2. Do the frame-profile run before and after (`wasm-build/frame-profile.mjs`, WebGPU, the same views). Pass:
   bindResources incl drops by at least 1.2 ms, and frame p50 drops.
3. Check that `gBlockSum` matches bit for bit in osg-bench, and that s989 WebGPU visual parity is unchanged.

## Risks and costs

- Browser: none new. CPU-only, no new WebGPU features.
- Multiplayer: none (render only).
- Risk: a stale binding when something changes without the flag seeing it (a texture's version within a run, a
  uniform `set` from a callback during the draw). The guards above and the block-sum parity cover it. If in
  doubt, the fast path keeps texture groups on the full path (smaller gain, about half).
- Assets and licences: none. Engine rebake only.
- It is cost-saving, so it is on for every tier and raises no budget question (`perf-budget.md`).

## Implementation spec (pass 53, OT3-1514): BR1

Code read at `9df2b86a9`. Files: `wasm-build/webgpu/wgpu_scene.{hpp,cpp}`, `wasm-build/webgpu/osg/
osg_wgpu_bridge.cpp`, `wasm-build/webgpu/wg_perf.hpp`.
**Re-checked at `8e6edefa0` (pass 95).** No commit touched `wasm-build/webgpu/` except via OT3-1538's 82dc48752
(`leafUniform`, `osg_wgpu_bridge.cpp:284`, now honours OVERRIDE; line counts elsewhere unchanged). All refs hold:
`bindResources` :2978, direct branch :3038, callers :4402/:5021, `bindGroupEpoch` :779/:1108/:1139, `texGen` :783
(bumps now also :2046, :2151, :2172, :2187, :5280: all must invalidate `lastBind`, which the epoch compare already
does), `DrawInputs` `wgpu_scene.hpp:179`, `StateInputs` :970, `WgRenderLeaf::render` :4511 (`needApply` :4532-4563,
`gSameGraphLeaves` :4551), `passBatchingWanted` `wg_perf.hpp:445`, `gBlockSum` :1163, `passBatching` read
`wgpu_scene.cpp:3687`. New risk: OT3-1538 writes per-instance and OVERRIDE material uniforms from update/cull
callbacks. They land before the draw and live on distinct StateSets, so two leaves with the same StateGraph still
see the same values and the serial rule stays sound; fading actors simply break same-graph runs (fewer fast binds,
not wrong ones). Add s1545/s1546 on WebGPU with `wgfastbind=0` vs `1` to the parity check.
- `Scene::Impl::bindResources(const Program&, const DrawInputs&, WGPURenderPassEncoder, WGPUComputePassEncoder)`
  (`wgpu_scene.cpp:2978`) loops every group and block; the direct matrices path is the `plan.matrices &&
  inputs.drawMatrices(dm)` branch (~3038, counted `perf.drawBlocksDirect`). Callers: the draw path (~4402) and
  the compute path (~5021). Invalidation counters already exist: `bindGroupEpoch` (:779, bumped :1108, :1139) and
  `texGen` (:783, bumped :1724).
- The bridge's `StateInputs : DrawInputs` (`osg_wgpu_bridge.cpp:970`) answers the asks; `WgRenderLeaf::render`
  (~4511) computes `needApply` (false when `rg == prev_rg`) and counts `gSameGraphLeaves`.

**The change.**
1. `wgpu_scene.hpp`, `class DrawInputs` (:179): add `virtual bool sameStateAsPrevious() const { return false; }`.
2. Bridge: a global `std::uint64_t gStateSerial` bumped by every `applyFast`, every direct
   `PerContextProgram::apply` the bridge sees (the drawables that set uniforms in `drawImplementation`), every
   `refreshBuiltins` and every texture bind outside `applyFast`. `WgRenderLeaf::render` records
   `gSameStateDraw = !needApply && serialAtLastDraw == gStateSerial` before `_drawable->draw`; `StateInputs::
   sameStateAsPrevious()` returns it. The kept-draw path (`keepDraw`) never sets it.
3. `Scene::Impl`: `struct LastBind { const Program* prog; std::uint64_t epoch, texGen, ringChain; small_vector of
   (bind group, dynamic offsets) per group; bool valid; } lastBind;`. At the top of `bindResources`, if `rp` (not
   compute), `inputs.sameStateAsPrevious()`, `lastBind.valid`, `lastBind.prog == &prog`, epochs equal and the
   uniform ring did not chain a new buffer since: re-pack only the blocks with `plan.matrices` (same code as the
   direct branch, new ring slice), `setBindGroup` for the groups whose offsets changed (the matrices' group), keep
   the others bound (WebGPU keeps bind groups across draws in a pass), `++perf.fastBinds`, return. Else the full
   path, then store `lastBind`. Invalidate `lastBind` at pass begin/end and on any `setPipeline` to another
   program.
4. Miss accounting: `noteMiss`/`unusedDraws`/`flushTextureNotes` must count the skipped draws; add the fast
   draw count to the per-run totals once (as the note says) so the `[gpu] perf` line is unchanged in meaning.
5. Rollback switch: `?wgfastbind=0` / `globalThis.__omwWgpuFastBind = false`, read once in `beginFrame` the way
   `passBatching` is (`wgpu_scene.cpp:3676`, `wg_perf.hpp:445 passBatchingWanted`); a `fastBindWanted(url,flag)`
   helper beside it, unit-tested in `wasm-build/webgpu/test/wg_perf_test.cpp`.

**Parity check.** osg-bench (`wasm-build/webgpu/tools/osg-bench`, built with `CXXX=-DOMW_WGPU_BLOCK_SUM`):
`gBlockSum` (`wg_perf.hpp:1163`) **bit-identical** with `__omwWgpuFastBind` true and false over the same frame
capture. Host test beside `test/wg_keep_test.cpp`: a fake `DrawInputs` sequence with same-state runs, a texture
change mid-run, a ring chain mid-run. Browser: s989 WebGPU image diff max 0 against `wgfastbind=0`.

**Measurement.** `fastBinds` per frame should be ~`gSameGraphLeaves` (~1,100 on the street view).
`frame-profile.mjs` WebGPU, Dec 1 views: bindResources incl down >= 1.2 ms (from 3.35/4.56), frame p50 down.
Budget: cost-saving, on for every tier.

**Risks.** A uniform or texture changed by a callback with no serial bump: guarded by the serial and the
block-sum; if in doubt keep texture groups on the full path (about half the gain). Effort 2-3 days. Engine
rebake (WebGPU build).
