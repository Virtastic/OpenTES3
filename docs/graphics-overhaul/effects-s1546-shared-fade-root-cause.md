# s1546 keeps failing: is a spell-effect fade still shared between two players? (OT3-1538)

Pass 240, code read only (no run). Priority: P2 (the proof is blocked; no player report of a wrong fade).

## The symptom

s1546 (`wasm-build/mp-scenarios/s1546-two-fades-one-mesh.mjs`): A and C cast `hearth heal` 500 ms apart and B
watches both copies of `e\magic_cast_restore.nif` (one NiAlphaController, 1 -> 0 over 1.07 s, CLAMP). It has
failed in every proof since it was written, against live too. On the hotfix 13 run C's region left its solo
curve by 0.398 (PAIR_MAX 0.15); A's region stayed on its curve.

## What the engine shares, and what it does not (followed in this tree)

| Step | Code | Per instance? |
|---|---|---|
| Material + `osg_FrontMaterial_diffuse` placement | `applyDrawableProperties(parentNode, ...)` puts the shared `osg::Material` on the NiTriShape's **group** (`nifloader.cpp` ~2935); ShaderVisitor's `apply(osg::Node&)` pushes requirements at that group, so the template uniform (`shadervisitor.cpp:723`) lands on the **group's** stateset, not on the Geometry | template (shared) |
| Controller | `AlphaController` goes into a `CompositeStateSetUpdater` (or alone if it is the only one) as the group's update callback (cull callback when AutoPlay), `nifloader.cpp:863-872` | callback |
| Clone | `SceneUtil::CopyOp` = `DEEP_COPY_NODES | DEEP_COPY_CALLBACKS | DEEP_COPY_USERDATA` (`clone.cpp:20`); `CompositeStateSetUpdater` copy ctor `osg::clone`s every child controller (`statesetupdater.cpp:103`) | **yes**: one AlphaController per instance |
| Statesets | not deep-copied (no `DEEP_COPY_STATESETS`); Geometry is not deep-copied either (only rig/morph/particles) | shared |
| Update path | `applyUpdate` makes two SHALLOW copies of the group stateset and calls `setDefaults` on each: a cloned Material and (9f5cc2bc3) a **new** `osg_FrontMaterial_diffuse`, which replaces the template's in that copy | **yes** |
| Cull path (AutoPlay) | `getCvDependentStateset` makes a fresh StateSet per cull visitor, `setDefaults` on it, pushed under the node's own set, so its uniform wins | **yes** |
| Time source | `addEffect` (`animation.cpp:~1876`) gives each effect its own `EffectAnimationTime` via `AssignControllerSourcesVisitor` | **yes** (update callbacks) |

So, as written, 9f5cc2bc3 gives each copy its own fade. No node or StateSet on the AlphaController path is shared
between A's and C's copies. The only shared objects are the template's group stateset (overridden per instance)
and the Geometry (no stateset that carries the uniform, unless a NiTextureEffect merge, `nifloader.cpp:930`, put
one there; that would freeze BOTH copies solid, which shows in the solo curve too, not only in the pair).

Two traps noted on the way, neither the s1546 cause:
- `addEffect` calls `getOrCreateStateSet()` on the cloned root (`configureSunAmbientOverride`,
  `setUpNormalsRTForStateSet`): that is the template's stateset, so those writes hit every copy. Same values
  every time, so harmless today; a per-effect value there would be OT3-1538 again.
- `AssignControllerSourcesVisitor` walks update callbacks only. An AutoPlay controller (cull callback) keeps the
  template's `FrameTimeSource`, i.e. global time: two copies of an AutoPlay mesh always agree. Not this mesh
  (s1546 needs per-cast timing and the solo curves show a 1 -> 0 fade from the cast).

## The likelier cause: the metric, not the engine

- **Overlap.** A and C stand 180 u apart (`SIDE = 90`) 350 u from B. The restoration cast static is a large
  additive burst around the caster; at 350 u its rim crosses the frame midline. In the pair run A's burst lights
  C's half (and vice versa) and additive blending sums, so C's D(t) in the pair is not C alone. That is one-sided
  by construction: A fires first and its fading burst sits in C's window (C's onset + 0.45..1.1 s), while C's burst
  starts after A's region is already mostly past its window. This matches the run: A on curve, **C off**.
- **The mask.** Each region's mask is "any pixel any burst frame moves by > MASK_D" over the half frame; with
  both bursts in one frame the C mask takes in A's rim pixels.
- The old bug would move ONE region by 0.3-0.5 whichever controller ran last, and would do it in the same
  direction every run. The same 0.3-0.4 on C against a build with the per-instance uniform (and live) is what an
  overlap does, not what the fixed controller does.

## Fix plan

1. **Discriminator (cheap, decides it).** Add a fifth run `pairX`: A casts a spell whose cast static is a
   DIFFERENT mesh (e.g. a Destruction self spell, `magic_cast_dst.nif`), C casts `hearth heal` 500 ms later. A
   different mesh cannot share a uniform with C's copy. If C still leaves its curve by > 0.15, the failure is
   overlap/metric; if C stays on its curve in `pairX` but not in `pair`, a shared state exists and step 3 applies.
2. **Metric fix (if overlap).** Spread the casters: `SIDE = 220` (440 u apart) and `GAP = 450`, keep each burst in
   its own half; build each region's mask from its OWN solo run only (soloA1 for A, soloC for C) and score the
   pair on those masks; assert the masks do not intersect. Keep PAIR_MAX 0.15. Effort: scenario edit + its static
   test, ~1 h; one 1-lane GPU run (~15 min).
3. **Engine fix (only if step 1 says shared).** Add an `OMW_TEST_HOOKS` probe that, for every live AlphaController,
   logs the uniform pointer it writes and its value per frame (`[fade] ctrl=<ptr> u=<ptr> a=<v>`); two copies with
   one `u=` pointer names the shared object. The fix is then where it lands: if it is the Geometry's stateset,
   deep-copy statesets for drawables under a node that carries a StateSetUpdater (CopyOp with
   `DEEP_COPY_STATESETS | DEEP_COPY_UNIFORMS` for those drawables only, not the whole graph: memory); if it is the
   root stateset, clone it in `addEffect` before writing. Engine rebake; ~0.5 day.
4. **Static test.** Extend `server/test/runtime-alpha-uniforms.test.ts`: assert `addEffect` never writes a
   per-effect value through the cloned root's shared stateset, and that s1546 builds its masks per region from the
   solo runs and asserts they are disjoint (fails on today's scenario).

Cost of the fix: nothing at run time for 1-2 (scenario only); step 3, if needed, a few hundred bytes per live
effect instance. Risk: none for players from 1-2; the proof stops blocking OT3-1538.
