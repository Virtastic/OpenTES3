# The inventory doll: fixed 512x1024 render, stretched and aliased on HiDPI (OT3-1065, pass 51)


## 2026-12-23: on WebGPU the figure is not there at all (OT3-3074)

**Seen:** the box is empty in five pictures of the build `60271e3a` (s2193, WebGPU, 1280x633), and in s1011's pair of 30 November the
figure is there on WebGL2 and missing on WebGPU.

**Cause (read, not run):** `InventoryPreview::setViewport` puts the drawing size into the camera's state set. WebGL2 applies it.
WebGPU's `targetFor` (`wasm-build/webgpu/osg/osg_wgpu_bridge.cpp`) reads only the camera's own viewport, 512x1024: the figure is drawn over the
whole texture and the window shows its lower left corner.

**Share of the figure's picture in the box (computed, width x height; the figure begins at about 30% from the left):**

| window | before OT3-1519 (the live build) | with OT3-1519 |
|---|---|---|
| 1280x633, default size | 16% x 13% | 31% x 26% |
| 1920x1080, default size | 32% x 29% | 64% x 59% |
| 2560x1440, default size | 46% x 43% | 91% x 86% |
| 1920x1080, maximized | 84% x 82% | 100% x 97% |

**Mend:** in `targetFor`, the pass viewport comes from the state set's VIEWPORT attribute when there is one; the target's size stays the
camera's. Engine rebake, no shader bake, no cost in a frame. Priority: first, it is a fault. Until then OT3-1519's smoother edges
cannot be judged on WebGPU, and s2001, which compares WebGPU with itself, can pass with two empty boxes.

## What we have now

- `openmw/apps/openmw/mwrender/characterpreview.cpp:380`: `InventoryPreview` renders the player into a fixed
  512x1024 RGBA8 RTT (`CharacterPreviewRTTNode`, line 151). Its projection is built once with aspect 0.5
  (`mAspectRatio`, line 154); `setViewport` (line 385) only crops the viewport to `min(texture, widget)`.
- `openmw/apps/openmw/mwgui/inventorywindow.cpp:945` `getPreviewViewportSize` multiplies the widget size by the GUI
  scaling factor, which on the web is `dw / w` (device pixels over CSS pixels, `windowmanagerimp.cpp:252-254`),
  so about 2 on a retina or 4K laptop. The viewport is then clamped to 512 x 1024 device pixels, and
  `updatePreviewSize` (line 554) maps the clamped region over the whole widget.
- Result on a DPR-2 screen: any avatar box wider than 256 CSS px (the default layout is 206x158 at scale 1 and grows
  with the window, `openmw_inventory_window.layout:15`) shows a 512-px-wide render stretched over more device
  pixels. The vertical clamp hits at 512 CSS px, so the doll is magnified and, once only one axis clamps, stretched
  wider than it is tall.
- MSAA is the only anti-aliasing the doll gets (`RTTNode(..., Settings::video().mAntialiasing, ...)`), and the web
  runs `antialiasing = 0` (`settings-default.cfg:676`; AA is the post-process edge pass, `play/index.html:3686`), which
  never sees this RTT. Edges of armour and hair are hard stair steps, and the magnification above makes each step
  2-3 device pixels.
- The race/character-creation preview (`RaceSelectionPreview`, line 521) is a fixed 512x512 with the same no-AA path.

## The improvement

- **ID1 (P2): size the RTT to the device.** Allocate the doll's texture at `ceil(widget * scale)` rounded up to 64,
  capped at 2048x2048 (and at `GL_MAX_TEXTURE_SIZE`), rebuilding it when the window or `scale` changes, and set the
  projection aspect from the actual viewport instead of the fixed 0.5. No more stretch; the doll is drawn at native
  resolution. Upstream behaviour at scale 1 is unchanged.
- **ID2 (P2): anti-alias the doll alone.** It is drawn only on change (`DrawOnceCallback`), so cost is per redraw,
  not per frame. Either give this RTT 4x MSAA regardless of the scene setting (WebGL2 supports multisampled
  renderbuffers; the `shouldAddMSAAIntermediateTarget` path already exists), or render at 2x and let the linear
  minification downsample (supersample). MSAA is cheaper in memory.
- **ID3 (P3):** the same two for `RaceSelectionPreview` (512x512, character creation: the first close look a new
  player gets at their character).

## Cost

- Memory: 2048x2048 RGBA8 plus depth = 32 MB worst case vs 4 MB now; a 4x MSAA intermediate at 1024x2048 about
  40 MB, freed when the window closes. Low tier: cap at 1024x1024 and skip MSAA.
- Frame time: zero per frame; one redraw of one character on equip or window resize (well under 1 ms on the A750).
- Effort: about one agent-day (ID1 and ID2), plus a screenshot scenario (inventory open at DPR 1 and 2).

## Risk

- Browser: a larger RTT on low-memory iGPUs; keep the cap per tier. The MSAA resolve must keep the premultiplied
  alpha the comment at line 91 depends on (`GL_ONE` source blend), and stay FXC-clean on WebGPU (OT3-1500).
- Multiplayer: none (local UI).
- Picking: `mapPreviewWindowToViewport` / `getSlotSelected` read the viewport; scale them with the new size.

## Rebake, assets, licence

Engine rebake (C++). No assets, no licence concern. Look stays vanilla (same doll, sharper).

## Priority

P2. Every player opens the inventory constantly, and HiDPI laptops are common among our players.

## Implementation spec (pass 56, INDEX rank 7, OT3-1519)

Read again on 2026-12-04 against `OpenTES3` (9752f43f7). One engine commit, landed with OT3-1521's HU1/HU2
(`ui-hidpi-gui-scale-text-icons.md`, which also specs the s1285 screenshot scenario that measures this).

### ID1: the RTT sized for the device, without rebuilding on resize

- **Where.** `mwrender/characterpreview.cpp`: `InventoryPreview` ctor :380 (512, 1024), `RaceSelectionPreview`
  ctor :521 (512, 512), `CharacterPreviewRTTNode` ctor :151-165 (aspect from the texture size), the
  `screenRes` uniform :277; `InventoryPreview::setViewport` :384-395 (clamps to `mSizeX/mSizeY`);
  `mwgui/inventorywindow.cpp:94` (built once), `getPreviewViewportSize` :945-951 and
  `mapPreviewWindowToViewport` :953+ (both already read `getTextureWidth/Height`, so they follow a bigger RTT).
- **Change.** A web-only factor `k` chosen once at construction: `k = clamp(ceil(gui scaling factor *
  max(__guiScale, __guiScaleMax)), 1, 2)` (HU2's `__guiScaleMax`; before HU2 lands, `__guiScale`), and `k = 1`
  on the low tier (`globalThis.__omwTier === 'low'`) or when `1024*k > GL_MAX_TEXTURE_SIZE`. Pass `512*k,
  1024*k` (and `512*k` square for the race preview). The projection aspect stays the texture's (0.5 / 1.0),
  so the framing and the viewport-crop behaviour are upstream's at every k; only the clamp in
  `getPreviewViewportSize` moves out of reach (a 1024x2048 RTT covers a 512x1024-CSS-px avatar box at DPR 2).
  No resize-time rebuild: the window can only grow to the canvas, and k already covers the largest scale.
- **Rollback.** `[GUI] web preview scale` (0 = auto as above, 1 = today); page `?dollscale=1`.
- **Parity.** k = 1 on DPR-1 screens (the harness default), so s1285's DPR-1 pass and every existing scenario
  see byte-identical inventory shots; `getSlotSelected` picks the same slot for the same widget click (a
  gtest is not practical here: check it in s1285 by clicking the doll's chest and reading the selected slot
  through the existing TEST hook used by the inventory scenarios).
- **Target.** s1285 `inventory` at DPR 2: doll box stair steps per 1000 edge px down >= 40% against
  `?dollscale=1` (magnification removed); no stretch (doll bounding box aspect within 2% of the DPR-1 shot).
- **Cost.** Memory at k = 2: 1024x2048 RGBA8 + D24S8 = 16 MB (inventory) + 8 MB (race, only in chargen), vs
  4 + 2 MB now. Frame: zero (DrawOnceCallback; one redraw on change).

### ID2: anti-alias the doll alone (supersample, not MSAA)

- **Why not MSAA.** The page comment at index.html :2359-2364 records that the multisample resolve blit renders
  black on the web's GLES path, and `RTTNode` (:152) only gets samples from `[Video] antialiasing` (0 on web).
  An MSAA doll would be a new, unproven path; supersampling reuses the working single-sample one.
- **Change.** On mid/high, `k_ss = min(2, 2048 / (1024*k))` extra factor on the RTT (k = 1 screens get a 2x
  supersampled 1024x2048 doll; k = 2 screens are already at the 2048 cap and get none), viewport and the
  widget's UV rect scaled by the same factor in `setViewport` / `updatePreviewSize`
  (`inventorywindow.cpp:554`); the RTT texture gets `generateMipmaps = true` (`RTTNode` 4th argument) so the
  2:1 minification is a proper box filter. Premultiplied alpha (`SetUpBlendVisitor`, :92, `GL_ONE` source
  blend) is unaffected by mips of a premultiplied image.
- **Rollback.** `?dollaa=0`. **Parity.** `?dollaa=0` shots equal ID1-only shots. **Target.** DPR-1 s1285
  `inventory`: stair steps down >= 30% against `?dollaa=0`; mip generation <= 1 ms per redraw (one
  `glGenerateMipmap` of 8 MB).
- **WebGPU.** The bridge must honour the RTT's mip request (check `osg_wgpu_bridge.cpp` RTT texture creation
  `mipLevelCount`); if it does not, ID2 is WebGL2-only until it does (switch defaults off under `?webgpu=1`).

### ID3

The race preview takes the same `k` and `k_ss` (512*k*k_ss square, cap 2048). Shot in s1285 only if the scenario
can open chargen; otherwise judged by a manual screenshot.

### Risks

The inventory widget's `ImageBox` UV maths at :554-570 must use the scaled viewport consistently (a mismatch
shows as a quarter doll: the s1285 shot catches it). Multiplayer: none.

**Re-checked at 84a1a3eba (pass 96).** `inventorywindow.cpp` (:94, :554, :945), `characterpreview.cpp:380`, `windowmanagerimp.cpp:252-254`, `osg_wgpu_bridge.cpp`: hold. Page: edge-AA comment 3554 -> 3686, SSAA comment 2271-2276 -> 2359-2364 (updated above). Tonight's merges: OT3-1538 may make an invisible or chameleon player draw translucent in the doll too (not checked whether the preview picks up the TransparencyUpdater); add an Invisibility still to the s1285 parity check so the AA'd doll RTT is seen with alpha either way. OT3-1546/1548/1549/1555: none.

**Verdict, doll transparency (pass 97, at d2fe7c114): no regression, the doll stays solid on web and desktop.** The only caller of `Animation::setAlpha` is `CharacterController::updateMagicEffects` (`mwmechanics/character.cpp:2970`), on the world actor's own animation. `CharacterPreview::rebuild()` (`characterpreview.cpp:358-367`) builds a separate `NpcAnimation` under its own `mNode`, and nothing calls `setAlpha` on it, so it never gets a `TransparencyUpdater`. OT3-1538's (82dc48752) OVERRIDE `osg_FrontMaterial_*` uniforms are added inside that updater on the world actor's `mObjectRoot`, which is not an ancestor of the preview's scene, so nothing leaks into the RTT. Vanilla Morrowind and desktop OpenMW also draw the doll solid when the player is invisible or chameleoned, so this is correct. The other half of OT3-1538 (`AlphaController::apply` pushes the faded diffuse) runs per instance on the preview's own nodes. It only changes a NIF that carries a NiAlphaController and it now matches desktop. Nothing to post on OT3-1538. The Invisibility still for s1285 that was suggested above is not needed for alpha: it would show a solid doll either way.

**Pass 98: no wearable NIF carries a NiAlphaController, so OT3-1538's AlphaController half never touches the doll or a worn item.** A read-only scan of the retail BSAs (Morrowind, Tribunal, Bloodmoon; later archive wins) covered 1698 NIFs: every mesh under `meshes\a\`, `meshes\b\` and `meshes\c\` plus every MODL of a BODY, CLOT or ARMO record in the three ESMs (1654 refs; the one unresolved ref is the placeholder string `add world art`, not a file). **0 contain NiAlphaController** (51 NIFs in the BSAs do, all elsewhere: effects, statics, creatures). So body parts, clothing and armor look the same on the web and on desktop before and after OT3-1538, on the doll and on the world actor; only the TransparencyUpdater (Invisibility/Chameleon) fades the world actor, and the doll stays solid as pass 97 says. Scanner: byte search for the type string in each extracted NIF (TES3 NIFs store block type names inline). Mods that add an animated-alpha armor would fade on both renderers alike.
