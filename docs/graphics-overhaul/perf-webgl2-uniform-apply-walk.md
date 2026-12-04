# WebGL2 still pays OSG's per-leaf uniform walk: 3.6-4.4 ms a frame that OT3-1029 removed only for WebGPU

Pass 47 (2026-12-04). This note is run-free. It uses the Dec 1 frame profiles in
`~/opentes3-work/logs/wg10-2-webgpu-sky/*.cpuprofile`, with wasm names from `wgbeat10`'s `openmw.js.symbols`.
Times are per frame: the profile time divided by the report's frame count (webgl2 126 and 112 frames, webgpu 120
and 97). Priority **P1** for UA1. It is the largest single WebGL2 CPU cost not yet covered by a note.

## What we have now

| per frame (ms) | webgl2 street | webgl2 east-up | webgpu street | webgpu east-up |
|---|---|---|---|---|
| `State::applyUniformList`, self (the merge walk over the stack) | 1.15 | 1.35 | 0 | 0 |
| `PerContextProgram::apply(const Uniform&)`, self (two `std::map` searches) | 2.46 | 3.01 | 0.03 | 0.01 |
| `Uniform::apply`, with the GL call (`wasm-to-js`) | 2.07 | 2.60 | 0.09 | 0.19 |
| WebGPU's replacement, `FastState::applyUniformsFast` (incl.) | — | — | 0.88 | 1.22 |
| **bookkeeping only (the first two rows, or the replacement)** | **3.61** | **4.36** | **0.88** | **1.22** |

- **On WebGL2 the bookkeeping costs 3.6-4.4 ms of a ~30 ms frame** (`frameP50` 29.6). That is 11-13% of the main
  thread's profile, the largest share of any function: `PerContextProgram::apply` is the top self-time row at
  7.6%.
- **What OSG does.** `State::apply(const StateSet*)` (`deps/src/osg/src/osg/State.cpp` ~801) calls
  `applyUniformList` or `applyUniformMap` for every StateSet applied, so for every leaf transition in
  `RenderLeaf::render`.
  - That call walks **the whole merged uniform stack**, about 30-50 uniforms at an exterior: fog, sun, shadow
    matrices, the light list, the material. It is a `std::map<std::string, UniformStack>` merged against the
    StateSet's own map, so the merge compares strings.
  - Each uniform then goes through `PerContextProgram::apply`. That searches `_uniformInfoMap`
    (`std::map<unsigned,…>`, by name id) for the location, and then `_lastAppliedUniformList` for the last
    (uniform, modified count).
  - The GL call is made only when something changed. The searches are made every time.
  - `RenderLeaf::render` adds 1.3-1.6 ms of direct `apply` calls (the builtin `osg_ModelViewMatrix`-style
    uniforms) on top of the 3.0-3.8 ms through `applyUniformList`.
- **WebGPU already fixed this, in OT3-1029.** `wasm-build/webgpu/wg_leaf.hpp` is header-only, free of OSG,
  host-tested in `test/wg_leaf_test.cpp`, and its header comment describes exactly this cost.
  - It keeps a **slot per (program, name id)**, filled once per program link, which holds the location and the
    last-applied entry.
  - It uses **`MergeById`**, the same merge in OSG's order and with OSG's OVERRIDE/PROTECTED rules, keyed by id.
  - The bridge's `FastState::applyUniformsFast` uses both. Its compare/apply/store is
    `PerContextProgram::apply`'s, so the calls made are the same. WebGPU pays 0.9-1.2 ms for the same walk.
  - It is enabled only for the WebGPU leaf (`gLeafMode`, `wgleaf`). The WebGL2 engine still runs stock OSG 3.6.5.
- Uniform name ids are dense: `Uniform::getNameID` hands out `s_uniformNameIDMap.size()`, so a flat vector
  indexed by id works.

## The improvement

- **UA1 (P1): run the WebGL2 draw through the same slot path.**
  - Option a, the smallest change: a `FastState`-style `State::apply(const StateSet*)` for WebGL2. It is
    `applyFast` without the WebGPU parts: `Uniform::apply` really calls GL, and there are no keep-replay or
    `gens` hooks.
  - Option b: patch OSG (`wasm-build/patches`) so that `PerContextProgram` keeps a `std::vector<Slot>` indexed by
    name id, rebuilt in `linkProgram`, and `State::applyUniformList` merges by id.
  - Either way the per-uniform cost becomes an index and a compare. Expected: from 3.6-4.4 ms to about 0.9-1.2
    ms, WebGPU's figure. That **saves about 2.5-3 ms a frame** on every WebGL2 client, roughly 8-10% of the
    frame.
  - Effort: 2-4 days (a or b), plus a host test against OSG's own order (`wg_leaf_test.cpp` already has the
    harness). Rebake: the engine. If option b is chosen, it also needs the builder rebuild (RC1 of
    `perf-osg-refcount-mutex-stale-builder.md`) so that the patched OSG reaches the image: ship it in the same
    builder rebuild.
- **UA2 (P2, after UA1): skip the walk when nothing on the stack changed.**
  - Within one draw traversal, uniform values do not change between leaves, apart from the builtin matrices
    and a few drawables that set uniforms in `drawImplementation` (`RipplesSurface`, `CompositeMapRenderer`,
    post-processing; they call `apply` themselves).
  - A stack generation (bumped on `pushStateSet`/`popStateSet` with uniforms and on program change) lets a leaf
    with the same program, the same generation and a StateSet without uniforms skip the walk entirely.
  - Expected: a further fraction of the remaining ~1 ms. It needs the counters in the measurement plan first.
  - Risk: a stale value on a drawable that changes a uniform behind OSG's back. Gate it with the s989 visual
    diff.
- **UA3 (P3): the GL half.** `Uniform::apply` spends 1.9-2.3 ms in `wasm-to-js`: real `glUniform*` calls,
  through the glue costs of `perf-webgl2-glue-per-call-overhead.md` (GG1-GG4).
  - Count how many calls re-send an unchanged value. A uniform whose modified count moves every frame (a
    callback calling `set` with the same value) uploads again on every program that uses it.
  - A value compare in `Uniform::apply` under a test-hooks counter would show it.

## Measurement plan

1. Under TEST_HOOKS, add counters per frame: leaves, `applyUniformList` calls, uniforms walked, location
   searches, and GL uniform calls. The WebGPU bridge already counts `gOsgFinds` and `gUniformApplies`, so reuse
   those names.
2. Do the same frame-profile run as Dec 1 (`wasm-build/frame-profile.mjs`, both renderers, the same views)
   before and after UA1. Pass: on WebGL2, `applyUniformList` + `PerContextProgram::apply` self time is 1.2 ms or
   less, and the frame p50 drops.
3. The s989 visual parity diff on WebGL2 must be unchanged, because the calls are the same by construction.

## Risks and costs

- Browser: none. It is CPU-only, needs no new GL features, and adds no memory beyond a slot vector per program
  (tens of KB).
- Multiplayer: none (render only). The peer is native and unaffected.
- Assets and licences: none. Engine rebake only (plus the builder rebuild for option b).
- It is cost-saving, so it is on for every tier and raises no budget question (`perf-budget.md`). Low-tier
  WebGL2 laptops gain the most, since they are the most CPU-bound.
