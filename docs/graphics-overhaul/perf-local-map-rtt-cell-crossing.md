# The local map's render-to-texture at a cell crossing (pass 43, code read)

> **LM1 and LM4 are on ot3-january (OT3-1526, 24 December), taken over by hand from `rank10-localmap.diff`; not baked, not measured.**
> Two things differ from the spec below. "Drawn" means drawn and whole: under WebGPU the camera also waits for the pipelines of its
> picture (OT3-2084) and for a composite map of the land that waits for one, and frames in which nothing was drawn are not counted, so there
> is no bound of 30 frames (`mwrender/untildrawn.hpp`; 1,200 pictures that lack something). And the engine reads `?mapdraw=4` and
> `?mapmsaa=1` itself; there are no `[Map]` settings for them. By the code each piece was drawn in three frames, not four: in the
> fourth the camera is switched off before the cull. The saving is two draws of three.

> **Rebuild (pass 328): not reached until the end.** Maps stay on the old path to the last step, and each map camera still draws more than once (`localmap.cpp`, `mFramesLeft(3)`). LM1 and LM4 are worth doing now.

Priority: P2 (LM1, LM2), P3 (LM3, LM4). Engine C++ only: engine rebake, and a peer rebuild only because the peer
links the same mwrender (the peer draws nothing, so its cost does not change). No assets, no licence questions.

## What we have now

- `openmw/apps/openmw/mwrender/localmap.cpp`. Every minimap segment is a `LocalMapRenderToTexture` (an `RTTNode`):
  an orthographic camera looking down on one 8,192-unit cell. It draws the whole `Scene Root` with
  `Mask_Scene | Mask_SimpleWater | Mask_Terrain | Mask_Object | Mask_Static | Mask_Lighting`. It is lit by a fixed
  sun override and has no shadows or fog.
- The texture is `local map resolution` (256, `settings-default.cfg:178`) times the GUI scaling factor
  (`LocalMap::LocalMap`). On a HiDPI or scaled page that is 384 or 512 px. The target is RGBA8 with D24S8.
- **Each camera draws four times, not once.** `mFramesLeft(3)` is decremented on each update traversal and the
  node is masked off only on the fourth, which still traverses (`CameraLocalUpdateCallback`, around line 990). The
  comment says the extra frames cover "a first traversal that draws nothing (a lazily created FBO under WebGL)".
  Under WebGPU, `holdOneShotRtt()` keeps the camera drawing for up to 1,200 frames until the device is ready
  (OT3-982). That is correct, and it happens only at boot.
- **Small-feature culling is off** (`setDefaults`: "not going to be reliable for this camera"). At 256 px a texel
  covers 32 units, yet every cup, coin and plant in the cell is culled and drawn.
- **MSAA intermediate target.** `shouldAddMSAAIntermediateTarget()` (`util.cpp:75`) adds one when
  `antialias alpha test` is on and `antialiasing > 1`, so the map pays for a multisampled resolve too.
- **When the maps render (exteriors).** `LocalMapBase::updateRequiredMaps` (`mapwindow.cpp:617`) requests every
  visible minimap entry that has no texture. `LocalMap::requestMap` renders again when a segment's set of loaded
  neighbours grows (`mLastRenderNeighbourFlags`). A straight cell crossing brings 3 new segments, and a diagonal
  crossing brings 5. The neighbour rule also makes some cells that are already drawn render again. In the worst
  case a crossing creates 3 to 8 cameras in the same frame, and each draws a full cell four times. That is
  **12 to 32 top-down full-cell scene draws, packed into 4 frames, in the same frames as the cell load itself.**
- **Interiors.** `requestInteriorMap` creates one camera per 8,192-unit segment of the interior's bounds, all at
  once. A large interior such as Mournhold or the Vivec cantons has several segments, so the load-in frame carries
  several more cameras times 4.

## Why it matters

- A cell crossing is already the worst frame of exterior play: paging, cell load and physics all land there.
  The map work is GPU fill and CPU cull work on top of it, on exactly those frames. Each camera's CPU cull walks
  the whole scene (the frustum is one cell, but the traversal starts at the root, with small-feature culling off).
  On the reference integrated GPU, about 5 RTT passes over a populated town cell (Balmora: on the order of 1,000
  to 2,000 drawables a pass) is plausibly several ms of CPU per frame for those 4 frames. **This is an estimate,
  not a measurement:** the attribution notes have no RTT row (see the step below).
- Friends crossing cells together each pay this on their own client. There is no MP coupling.

## Improvements

- **LM1: draw once, after a draw that really happened.** Replace the blind countdown with a draw counter. A
  `FinalDrawCallback` on the RTT camera (as `characterpreview.cpp` does for the portrait) sets `mDrewOnce`, and
  the update callback masks the node off on the traversal after that. Keep the WebGPU hold as it is. The cost
  goes from 4 draws to 1, plus at most one empty traversal. Risk: the black-minimap saga in the file's comments.
  The guard is that the node stays live until a draw callback has fired, which is stricter than "3 frames", not
  looser. A test: the s-scenario that reads the minimap's centre pixel (if one exists; otherwise add a debug
  counter `localmap.draws` and assert 1 per segment).
- **LM2: spread the cameras, one or two new segments per frame.** Queue the `setupRenderToTexture` calls and add
  at most N (tier: 1 low, 2 mid, 4 high) a frame. The minimap fills in over 3 to 5 frames (about 80 ms), which
  is not visible because the widget shows the previous texture or fog of war until then. This takes the crossing
  frame's map cost from (all segments x 4) to N x 1.
- **LM3: cull small features in the map camera.** Turn `SMALL_FEATURE_CULLING` on with a pixel size of 2 or 3
  (at 32 units a texel, anything under about 64 units is below 2 texels). The upstream comment calls it
  "unreliable" because an ortho camera's projected size differs from perspective. OSG computes it from the
  projection, so check a frame of Balmora's map with it on and off before trusting it. Or cull by class instead:
  leave out `Mask_Object` items under a bound radius of 32. That is a look call only if clutter on the minimap is
  wanted (vanilla's map does show the tables but not the cups at this scale).
- **LM4: no MSAA intermediate for the map.** Pass `false` for the map's RTTNode. The map is downsampled into a
  256 px widget anyway, and the alpha-to-coverage edge gain is invisible there. This saves a resolve and a 4x
  colour target per camera.

## Cost and budget

All four reduce cost (`perf-budget.md`: zero-cost or cost-saving, so they qualify for the low tier by default).
Effort: LM1 and LM4 are half a day together, LM2 is 1 day, and LM3 is half a day plus the frame check. Memory:
LM4 frees the MSAA target for the 4 frames it lives.

## Measure first (no run in this pass)

- An `rtt=` count and the time of the cell-crossing frame on the telemetry line (OT3-1074's telemetry). Compare
  s989 at Seyda Neen and Balmora, walking across a cell border, with the map at 256 and with
  `local map resolution = 0`-equivalent disabling (a debug switch that skips `requestMap`). The difference is the
  map's share of the crossing hitch. This decides LM2's priority.

## Browser and MP risk

- None for MP. Fog-of-war saving (`saveFogOfWar`) does not depend on how many times the camera draws.
- Browser: LM1 touches the code path that was black on WebGL2 for a long time. Keep the explicit RGBA8 format,
  the `Mask_Lighting` mask and the `osg_Fog_*` overrides exactly as they are, and change only when the node is
  turned off.

## Related

OT3-1049 (the light-list cache gives this camera the main view's light positions), OT3-982 (the WebGPU hold),
OT3-1074 (telemetry), OT3-1132 (small-feature culling per tier, the main view's counterpart of LM3).

## Implementation spec (pass 57, OT3-1526): LM1 + LM4

Ticket OT3-1526 (filed in pass 57; the note had none). Lines are at `1d69b3510`.

| item | file / function (line) | change |
|---|---|---|
| LM1 | `apps/openmw/mwrender/localmap.cpp`, class `LocalMapRenderToTexture` (members :85-99) | add `std::atomic<bool> mDrewOnce{false}` and `int mFramesWaited = 0` (web only, `#ifdef __EMSCRIPTEN__`) beside `mFramesLeft` |
| LM1 | `LocalMapRenderToTexture::setDefaults` (the camera set-up RTTNode calls once per view) | `camera->setFinalDrawCallback(new MapDrewCallback(this))`: a `osg::Camera::DrawCallback` whose `operator()(osg::RenderInfo&)` stores `mDrewOnce = true`. It runs on the draw side after the camera's render stage, so it fires only when the FBO really drew (the lazily created FBO case the comment at :85-93 guards against does not fire it) |
| LM1 | `CameraLocalUpdateCallback::operator()` (:955-990), the countdown at :969-976 | web: `if (node->mDrewOnce \|\| ++node->mFramesWaited > 30) { setNodeMask(0); mActive = false; }` else traverse. The OT3-982 WebGPU hold just above (`holdOneShotRtt`, :960-966) stays first and unchanged. Native keeps the countdown |
| LM1 switch | `play/index.html` `[Map]` writer (beside `local map resolution`) | `?mapdraw=4` writes `web local map draw once = false` (old 3-frame countdown); default true. New key in `files/settings-default.cfg` `[Map]` and `components/settings/categories/map.hpp`, or `webgfxsettings.test.ts` fails |
| LM4 | constructor :786 | `shouldAddMSAAIntermediateTarget()` becomes `Settings::map().mWebLocalMapMsaa && shouldAddMSAAIntermediateTarget()` on the web; default false. `?mapmsaa=1` restores |

- **Counter** (TEST builds only, beside `__omwLightStats` under `OMW_TEST_HOOKS`): `window.__omwLocalMap = {segments, draws}`,
  `draws` incremented in the final-draw callback. The OT3-1105 rule applies: `verify-images.sh` must refuse a release
  `openmw.js` that names it.
- **Parity check:** the minimap's pixels. s992's walk already crosses cells on both renderers; add a read of the map
  widget's texture (or a screenshot crop of the HUD minimap) at the end of each crossing with `?mapdraw=4` and the
  default on the same bake: per-pixel difference under 2/255 on 99% of pixels (LM4 changes alpha-tested edges at
  most, invisible at 256 px). A black or cleared segment (the old bug) is a FAIL: the crop's mean luminance must
  be above the fog-of-war colour's.
- **Measurement target:** `__omwLocalMap.draws / segments` = 1.0 (today 4.0) on WebGL2; on WebGPU 1.0 after the
  hold. The crossing frame: s989-style frame p95 over the 4 frames after a crossing, expected -1 to -3 ms on mid
  (3-8 segments x 3 saved full-cell draws), and one fewer resolve per segment from LM4.
- **Risks:** the black-minimap history (localmap.cpp :85-93). The rule "masked off only after a draw callback
  fired" is stricter than 3 frames; the 30-frame bound keeps a device that never draws from holding the camera
  forever (it then behaves like today plus 27 frames). WebGL2 draw callbacks run on the same thread (no threading
  model on the web), so the atomic is cheap insurance. MP: none (client only). No shader, no WebGPU corpus change.
- **Harness runs:** batch items 20 and 21 in `SESSION-LOG.md` (pass 57).

**Re-checked at 84a1a3eba (pass 96).** `localmap.cpp`, `mapwindow.cpp:617`, `util.cpp:75`, `map.hpp`: no commits since the spec, all hold. Tonight's merges: OT3-1548's ?cacheexpiry and s1549-cache-crossing (OT3-1556) measure the same crossing stall LM1+LM4 targets (worst frame/p95 per crossing); measure LM1 with s1549's route and the default expiry, and do not credit a cacheexpiry gain to LM1 or the other way round. OT3-1549's boot marks and OT3-1555's reload: none. OT3-1538/1546: none.

**Exact diff (pass 130):** `~/opentes3-work/gfx-diffs-combined/rank10-localmap.diff` (sha256 `20a875f089cd`, eighth
patch in APPROVE-PATCHES), on 017e4a810. As specced, plus: the OT3-982 hold clears `mDrewOnce` while it holds (a held
frame drew only into the hidden GL context, so it must not count); the draw callback is set in both modes so the TEST
counter also measures `?mapdraw=4`; `?mapmsaa=1` is a page writer beside `?mapdraw=4` in a new `[Map]` block;
`S992_QUERY` added to s992 for item 20 (since pass 138 on OpenTES3 as `770f58f36`, no longer in the diff). Static test `localmapdraw.test.ts`: 7 fail before, 7 pass after.
