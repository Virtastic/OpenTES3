# Upstream removed the water refraction RTT: one whole scene pass less (OpenMW !5501)

> **Rebuild (pass 328): obsolete, step 2.** !5501 was worth it for the second walk through the scene on the CPU. From a list that walk costs next to nothing. The graphics time of the pass stays, so look again at low.

> **Pass 330: how much is drawn twice is now computed,** and a distance limit is the cheap half of the gain: [`water-refraction-distance.md`](water-refraction-distance.md).

Pass 60 (2026-12-04). Run-free: upstream MR text, our `openmw/` tree and `play/index.html`. Priority **P1**
(the largest CPU saving upstream made since our fork), **effort L**, port only after a look A/B.

## What we have now

- The web turns water refraction **on** for every tier (`play/index.html` ~3328, `?norefr=1` off; rtt size 1024).
- `apps/openmw/mwrender/water.cpp:287` `class Refraction : public SceneUtil::RTTNode`: a second camera that culls
  and draws the scene again (everything under its cull mask, `sDefaultCullMask`) into a 1024 colour + depth target,
  every frame the water is in view. On the web we are CPU-bound (`perf-budget.md`), so that pass costs a full extra
  cull plus a second round of OSG state application and draws (the uniform walk, `perf-webgl2-uniform-apply-walk.md`,
  is paid again per refraction leaf). It has never been timed alone; the Dec 1 profiles fold it into the frame.
- Known look faults that come from the RTT: refraction depth precision far away (#7853), refraction vs non-refraction
  water looking very different (#6359), blended objects under water wrong (#6153), artifacts (#4749, #2633).

## What upstream did

[OpenMW !5501 "Remove refraction RTT"](https://gitlab.com/OpenMW/openmw/-/merge_requests/5501), merged 2026-08-25
(`4fad38e10c`, 44 files; closes #7853, #6359, #6153, #4749, #2633, #6912, #7029):

1. the opaque depth blit moves into a new render bin that also copies colour;
2. the water shader reads that opaque colour/depth copy for refraction instead of a separate scene render;
3. the transparent bin is sandwich-sorted so the water plane draws in the middle; objects straddling the water are
   drawn twice with opposing clip planes (so blended objects still show through and under water).

Upstream follow-ups touch the same code: `!5678` (strict depth test for water, #8853) and `!5691` (no division by
zero in the first water normal layer). Port them together.

## Does it apply to the web?

- **WebGL2: yes.** A mid-frame colour+depth copy is `glBlitFramebuffer` (or a copy draw), both core in WebGL2; the
  web has MSAA 0, so no resolve trap. One copy of a canvas-sized colour/depth costs GPU bandwidth (HiDPI: up to the
  4 MP cap) against a whole CPU scene pass saved: a good trade for a CPU-bound client.
- **WebGPU: yes, with work.** Our renderer must map the new bin's copy to `copyTextureToTexture` (depth: only
  whole-subresource copies of depth formats, or a small copy draw) inside the pass sequence; the pass split at the
  bin boundary ends and restarts the render pass. Check the WebGPU backend's RTT/bin handling before estimating.
- **Multiplayer:** none (client look only). **Rebake:** engine rebake; shader edits ship in `openmw.data`.

## Port

- Effort **L** (2-4 days): 44 files upstream, our fork diverges in `water.cpp`, the water shaders and the light
  manager (OT3-1049 keys light StateSets by view matrix; refraction shares the main view, so that part simplifies).
  Take the MR's diff on top of our 0.52 base, keep `?norefr=1` as rollback, keep reflection detail 0 unchanged.
- Expected saving: the refraction camera's cull + draw. Order of magnitude: the interior reflection estimate
  (`water-interior-fake-sun-glint-lamps.md` IW2) and the scene pass share suggest **1.5-4 ms a frame on a coast or
  in Vivec**, zero where no water is in view. Measure with s989 coast frames before/after on both renderers.
- **Risks:** look change at the waterline (straddlers double-drawn, sandwich sort), underwater view (s-scenarios
  in `archive/underwater-view-diving.md`), the sea-glow lights SG6 note (no refraction pass to drop any more),
  WebGPU pass split cost. Needs a LOOK CALL screenshot set (coast, Vivec canals, underwater, Bitter Coast) on both
  renderers.
- Ticket: OT3-1529 (Backlog, LOOK CALL, child of OT3-1065).

**Re-checked at 84a1a3eba (pass 96).** `water.cpp` (:287 and the RTT setup) and `files/shaders/compatibility/water.frag` untouched since the note; the `?norefr=1` path is pending batch item 25 and still unrun. Tonight's merges: none touch water. OT3-1546's ?expfog=1 changes the fog the waterline blends into, so item 25's A/B must run with no look switch. OT3-1548's ?cacheexpiry is unrelated (mesh cache, not RTT).

## Port plan (pass 126, head `1b3297007`)

Run-free. Source: the MR's own diff (`gitlab.com/OpenMW/openmw/-/merge_requests/5501.diff`, fetched 2026-12-04, 44
files, about +700/-290), read against our tree. **Batch item 25 decides whether to start at all** (gate below); item 34
gives the look-call stills. Nothing here is written as code.

### Gate before step 1

Item 25 (`s989`, `MEASURE_AB_QUERY=norefr=1`, both renderers) prices the RTT we would remove. `norefr=1` is an upper
bound on the saving: it drops the second scene pass and adds nothing, while the port adds one colour+depth copy and
some sort work. Go if a water view drops >= 1.5 ms (keeps rank 4); park if < 0.8 ms (out of the top 10). Between the
two, port only steps 1-2 (bug fixes and the copy) and decide again.

### How the MR applies to our tree

`git apply --check --directory=openmw` of the raw MR diff on `1b3297007`: **27 of 44 files apply clean, 17 fail**
(`water.cpp`, `postprocessor.cpp`, `transparentpass.cpp`, `stateupdater.cpp`, `nifloader.cpp`, `settingswindow.*`,
`fog.glsl`, `water.frag`, `terrain.frag`, `groundcover.{frag,vert}`, `bs/default.frag`, `bs/nolighting.frag`,
`lib/core/fragment{,.h,_multiview}.glsl`). Every failure is a web edit in the hunk's context, not a different design.
Every shader edit must also land in the mirror under `fsroot/resources/shaders/` (it differs only by the two header
lines), and `wasm-build/webgpu/permutations.mjs` (`WATER(true/false)`, :183, :252) must follow the new define set.

| upstream (MR) | ours today | what to do |
|---|---|---|
| `water.cpp`: delete `class Refraction` and every `mRefraction` use | `class Refraction` :287-377 (web clip-plane code :296, :322, :355, OT3-1014); uses :562-574 (cull callback), :590-593, :617-625 (creation), :711-720 and :737-741 (`ShaderWaterStateSetUpdater`), :752, :762 (`waterRefraction` define), :805-806, :824-827, :886-887, :913-914, :973-974; `water.hpp` :47, :67 | Delete the class and the uses. Keep `ClipCullNode` and the web `clipPlane` code: the Reflection (:379-460) still uses them (OT3-1016). `waterRefraction` define reads `Settings::water().mRefraction` |
| `water.cpp`: the shader water goes to `RenderBin_DepthSorted`/`DepthSortedBin`, blended, depth write off, binds `opaqueColorTex` + `opaqueDepthTex` on reserved global units, `waterSurface` uniform | `setDefaults` :700-725 still branches on `mRefraction` (opaque bin with refraction, `RenderBin_Water` without); `apply` :731-745 binds units 2/3 | Take upstream's version; units come from `ShaderManager::reserveGlobalTextureUnits` like soft particles (`renderingmanager.cpp:345`) |
| `water.cpp`: `getEyeLocal().z() > 0` becomes `>= 0` (camera exactly at the surface) | :248 | Take as is |
| `water.cpp`: reflection depth `GL_DEPTH24_STENCIL8` -> `GL_DEPTH32F_STENCIL8` | :390 | Take; WebGL2 core format. WebGPU: check the bridge's format map has `depth32float-stencil8` (it already does for FBO_Primary, OT3-962) |
| `renderbin.hpp`: `RenderBin_Water = 9` becomes `RenderBin_OpaqueResolve = 9` | :12; also `createSimpleWaterStateSet(..., RenderBin_Water)` at `water.cpp:650` | Rename; the simple (non-shader) water moves to `RenderBin_DepthSorted` as upstream |
| new `opaqueblit.{hpp,cpp}`: `OpaqueColorBinCallback`, a bin at 9 whose draw callback blits colour+depth from FBO_Primary to FBO_OpaqueDepth | our depth-only blit lives in `TransparentDepthBinCallback::drawImplementation` (`transparentpass.cpp:69-180`): the web raw `::glBlitFramebuffer` (:22-27, :163), the once-checked latch `sWebBlitState` (:90, :175), the WebGPU hand-off `WebGpu::copyOpaqueDepth` (:28-36, :128) | Move all three web pieces into `OpaqueColorBinCallback::resolve`, adding `GL_COLOR_BUFFER_BIT`. The latch then guards colour+depth together; on a latched failure, fall back to `refraction=false` behaviour (the water shader's no-refraction branch), never a black copy |
| `transparentpass.cpp`: the blit removed; the post-pass skips the water drawable | the web already skips the post-pass (comment :76-84) | Delete the blit (it moved), keep the web early return |
| `postprocessor.{hpp,cpp}`: `Tex_OpaqueColor` (7th texture), `FBO_OpaqueDepth` gets COLOR0, `setupTransparentBin(water)` installs `WaterAwareTransparentBin` as the `DepthSortedBin` prototype, depth textures NEAREST, the `__APPLE__` dummy colour buffer removed | `TextureArray` 6 (`postprocessor.hpp:62`); `setName("opaqueTexMap")` :684; `FBO_OpaqueDepth` :744; `__APPLE__` block :752; the web forces sized `GL_RGBA8` on colour targets and `RGBA16F` under OT3-1110 (:634 on) | `Tex_OpaqueColor` must be **the same sized format as `Tex_Scene`** (RGBA8, or RGBA16F when the float scene is on), or `glBlitFramebuffer` raises INVALID_OPERATION on WebGL2 and WebGPU's `copyTextureToTexture` refuses it. Render scale: size it with `renderWidth()/renderHeight()` like the rest |
| new `waterawaretransparentbin.{hpp,cpp}` (+199): sorts the transparent bin into under-water / water / above-water / straddling, draws under, then the water (after a second opaque-colour resolve so the water sees blended things under it), then above; straddlers twice with opposite clip planes | nothing | New files; see the clip-plane conflict below |
| `stateupdater.{hpp,cpp}`, `renderingmanager.cpp`: underwater fog colour/start/end and `waterHeight`/`waterEnabled` as scene uniforms; `setFogColor` removed; clear colour picks the underwater fog | `isUnderwater` at `renderingmanager.cpp:809`, `setFogColor` :817 and :1342; rank 6's `fogmanager` boost and `webDayCap` uniform touch the same function family | Hand merge after rank 6 lands (see conflicts) |
| `fog.glsl` (+63): `applyFog` becomes `computeFog` with **per-fragment underwater depth fog** for every object below the water plane seen from above, plus the underwater fog set when the camera is below | `fog.glsl` carries our exp-fog (OT3-1546 `?expfog=1`) and the radial/linear split | Merge by hand; keep exp-fog as an option inside `computeFog` |
| `water.frag` (+51/-42), `water.vert` (+2), `lib/core/fragment*.glsl`: `sampleRefractionMap`/`sampleRefractionDepthMap` replaced by `opaqueColorTex`/`opaqueDepthTex`; `hasOpaqueGeometry()` 3x3 depth test for the sky; refraction offset suppressed where the distorted sample lands on something nearer than the surface | our `water.frag` :164-262 (refraction), plus web `reflectionBlur` taps (:174), `@sceneDither` (:281), `@useGLES` sun uniforms (:95-97) | Hand merge; keep the web blocks |
| `objects.frag`, `terrain.frag`, `groundcover.*`, `bs/*.frag`, `particle/soft.glsl`, `nifloader.cpp`, `scenemanager.*`, `shadermanager.*` (`Slot::OpaqueColorTexture`), `quadtreeworld.cpp`, `rtt.cpp` | small, mostly the fog call change | Mechanical |
| `settingswindow.*`, `settings-default.cfg`, `water.hpp` settings, docs | the refraction scale setting goes | Drop `refraction scale` from the UI; keep the `refraction` bool (`?norefr=1` stays the rollback) |

Follow-ups to take in the same port: **!5678** (strict depth test for the water, #8853) and **!5691** (no division
by zero in the first normal layer). Pass 127 fetched both diffs and ran `git apply --check --directory=openmw` on
`0ea0a29a4`:

| MR | hunk | result on our tree | why |
|---|---|---|---|
| !5691 | `files/shaders/compatibility/water.frag` :110, first `normalCoords` call's previous normal `vec3(0,0,0)` becomes `vec3(0,0,1)` | **clean** (offset +9, at :119) | `normalCoords` normalises the previous layer's normal; a zero vector is 0/0, NaN on strict drivers (ANGLE/Mesa and WGSL after translation may differ from desktop GL). One-line shader change, independent of !5501 |
| !5678 | `components/sceneutil/waterutil.cpp` :80, `AutoDepth` becomes `AutoDepth(osg::Depth::LESS)` | **clean** (offset +22, at :102) | the simple-water state set (no shaders, the local map's `Water_Map_Alpha` plane via `water.cpp` :540/:648); unchanged by our web work |
| !5678 | `apps/openmw/mwrender/water.cpp` :546, the same LESS on the shader water's `DepthSortedBin` state set | **fails** | the context is !5501's new code (`waterSurface` uniform, `RenderBin_DepthSorted`). Our tree still has the pre-!5501 shape at :711-724 (refraction on: `RenderBin_Default`, no depth attribute; off: `RenderBin_Water` with `AutoDepth` LEQUAL at :721). Not a web conflict: it applies once step 3's `water.cpp` lands |

Web check for !5678: the fix is about water clamped to the far plane drawing over the sky at equal depth. On the web
reverse-z is always off (`depth.cpp` :118-133, WebGL2 has no clip_control), so `AutoDepth::setReversed(false)` and
LESS stays LESS against a far clear of 1.0; the bug and the fix both apply. On WebGPU the bridge must map
`osg::Depth::LESS` to `"less"`: `wgpu_scene.cpp` :302-320 `toWgpu(CompareFunc)` already maps Less, so confirm in the step 3
review, item 34 stills over open sea at the horizon on both renderers). If we take the off-path LEQUAL at :721
before step 3, the same one-word change applies there by hand; it is cheap but adds nothing until a far-clamped
water case shows on the web, so take it with step 3.

### Conflicts with our own web work

1. **Water web paths (OT3-1014/1016).** The clip-plane uniform the RTT cameras write (`clipPlane`, reset to 0 on the
   root in `renderingmanager.cpp` ~:446) stays for the reflection. `WaterAwareTransparentBin` draws straddlers with
   `osg::ClipPlane`; **GLES has no fixed clip planes** (that is why OT3-1014 exists). The web version must set our
   `clipPlane` uniform on `mClipStateSet` instead of an `osg::ClipPlane` attribute, both signs, and the scene shaders
   already discard on it. This is the one real design change against upstream.
2. **OT3-1517 IW1** (`~/opentes3-work/gfx-diffs-combined/rank6b-iw1.diff`, ready, not merged): it edits
   `ShaderWaterStateSetUpdater` (`water.cpp` hunks at :727 and :744, the very `setDefaults`/`apply` the MR rewrites)
   and `water.frag` :106-282. Textual conflict, no design conflict: IW1's `waterInterior`/`waterLights` uniforms are
   added on the same stateset. **Order: IW1 first** (approved patches go in before an L-sized port), then rebase the
   port on it.
3. **Rank 6 clamps** (`rank6-parity.diff`): touches `renderingmanager.cpp` (globalDefines :250, the root uniforms
   :446, `configureFog` :565), `fogmanager.*` and the light clamp shaders, none of the MR's hunks textually (the MR's
   `renderingmanager.cpp` applies clean today). The meaning overlaps: rank 6's underwater range clamp
   (`fogmanager`) feeds `getFogStart/End(true)`, which the port turns into scene uniforms. Re-check the underwater
   numbers after both; land rank 6 first.
4. **OT3-1541 F1** (the refraction RTT fogged because its fog-off attribute is inert on the web): **goes away** with
   the RTT. Close F1 as superseded when step 3 lands; do not port its fix.
5. **WebGPU bridge pass sequence** (`wasm-build/webgpu/osg/osg_wgpu_bridge.cpp`). Today the bridge copies only the
   depth, and only when a later draw samples `opaqueDepthTex` (`Recorder::copyOpaqueDepth` :3621,
   `writeOpaqueDepth` :3607, the look-ahead `binSamplesOpaqueDepth`/`laterBinSamplesOpaqueDepth` :3556-3600,
   `OpaqueDepthRedirect` :774-782). The port needs: (a) a colour copy beside the depth one (`copyTextureToTexture`,
   same format, ends and reopens the scene pass with loads like the distortion split does); (b) the look-ahead to
   also trigger on `opaqueColorTex`, which the water stateset now carries, so every water frame pays one pass split;
   (c) `WaterAwareTransparentBin`'s second resolve (before the water) is a **second** split inside the transparent
   bin. Budget two pass ends per water frame. On WebGPU a pass end/reopen is cheap on the CPU but costs tile
   loads/stores on the GPU; item 25 on WebGPU is the check. The redirect table must hold both textures.
6. **`?expfog=1` (OT3-1546)** changes the fog the waterline blends into: every A/B in the steps below runs without
   look switches, as item 25 does.
7. **Reverse-Z.** `hasOpaqueGeometry()` uses `@reverseZ`; the WebGPU path runs reverse-Z (the OT3-984 comment) and
   WebGL2 may not. The define exists in our shader manager; check both renderers' sky pixels in step 3's stills.

### Steps (each one testable alone)

| step | content | parity check | measurement |
|---|---|---|---|
| 1. Fixes with no structure change | `getEyeLocal >= 0` (:248), `ior` `>=` in `water.frag`, reflection depth to `DEPTH32F_STENCIL8` (:390), !5691's normal-layer division (applies clean), !5678's `waterutil.cpp` hunk (applies clean) | `?norefr=1` and default stills (item 34 places) match before/after except the surface-height case | none (no cost) |
| 2. Colour copy, unused | `Tex_OpaqueColor`, `FBO_OpaqueDepth` COLOR0, `OpaqueColorBinCallback` at bin 9 with the web blit, latch and WebGPU colour copy moved from `transparentpass.cpp`; nothing samples the colour yet | soft particles and distortion unchanged (they read the same depth from the new place): s990 water/particle stills identical; WebGPU: the colour copy readback via the existing debug readback matches the scene before the transparent bin | cost of the copy alone: s989 frame p50/p95 vs step 1 on both renderers (expect GPU only, < 0.3 ms at 1080p; HiDPI 4 MP the worst case) |
| 3. Water reads the copy, RTT gone | `Refraction` deleted; water to `DepthSortedBin` with `opaqueColorTex`/`opaqueDepthTex`; `water.frag`/`fragment*.glsl` changes; plain `DepthSortedBin` (no sandwich yet), so blended things under water draw before the water as plain back-to-front sorting gives; !5678's `water.cpp` hunk (LESS on the new `DepthSortedBin` state set; applies only on top of this step) | look stills: coast, Vivec canals, Bitter Coast, underwater, Seyda Neen street (item 34 set) vs step 2; sky reflected over open sea (`hasOpaqueGeometry`); `?norefr=1` still works | **the saving:** s989 vs step 2, same views as item 25; should be item 25's figure minus step 2's copy |
| 4. Per-fragment underwater fog | `fog.glsl` `computeFog`, the `StateUpdater` underwater uniforms, `renderingmanager` fog update; the object/terrain/groundcover/bs shader calls | objects seen through the surface are tinted by depth (before step 4 they show untinted, since the RTT's fog is gone): stills of the shallows at Seyda Neen and a deep view at Vivec; interior water (IW1) unchanged | per-fragment cost on every scene shader: s990 GPU time, both renderers, a view with no water (should be noise) |
| 5. Sandwich sort | `WaterAwareTransparentBin` with the web `clipPlane` uniform for straddlers; the second resolve; WebGPU second split | blended objects crossing the surface (boats' sails no, but kelp, Vivec canal plants, slaughterfish fins, the Mournhold/Vivec sewer edges, spell effects at the surface) drawn once above and once below with no seam; HUD check: no change | CPU cost of the sort (4 lists per frame, a world bound per leaf) on s989's busiest canal view; second split cost on WebGPU |

Steps 1-2 are safe to land at any time (no look change; step 2 costs a copy that buys nothing until step 3, so land
2 and 3 in the same bake). Steps 3 and 4 must ship together: step 3 alone loses the underwater fog the RTT used to
give. Step 5 can follow later; without it, blended straddlers look as they do today with refraction off.

### The look question for the maintainer

What changes at the waterline (to be shown with item 34's stills plus step 3-5 stills):
- **Under-surface objects get depth fog in their own shader** (step 4) instead of the RTT's fog: the colour is a fixed
  `WATER_COLOR` (0.09, 0.116, 0.127) scaled by the sun's ambient, fading over 2500 units. Shallow water looks more
  like the bottom tinted blue-grey and less like the old smooth gradient; deep water a little darker. This is the
  upstream look since August, and it fixes #6359 (refraction on/off looked very different).
- **No refraction scale.** The RTT squashed the underwater view vertically (`refraction scale`); the copy cannot, so
  the bottom looks where it is. Hardly visible at the vanilla 1.0 scale the web uses.
- **Far water** loses the RTT's depth-precision banding (#7853).
- **Blended things under water** (particles, translucent meshes) show through the surface (#6153); with step 5,
  half-submerged ones are cut cleanly at the surface instead of drawn wholly in front of or behind the water.
- **Shore wobble** (`wobblyShores`) now fades into the opaque copy: same look, one frame of the scene instead of a
  re-render.
- Edge case: the refraction now shows exactly what was drawn opaque that frame, so **a first-person weapon dipped in
  water is not refracted** (it draws in bin 12, after the copy). Upstream accepted this.

Question: accept upstream's waterline (one shot of the five places on both renderers, before/after), or keep the RTT
look and the cost. Recommendation: accept if item 25 shows >= 1.5 ms; the look moves toward vanilla Morrowind's flat
tinted water, not away from it.
