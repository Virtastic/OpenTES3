# HiDPI GUI sharpness: canvas budget, stale font rasters, fractional scale, no GUI mips (OT3-1065, pass 52)

Rendering quality only. The HUD and menus keep their vanilla content and layout. Ticket OT3-1521.

## What we have now

- **Canvas budget.** `play/index.html` (~2265-2310) sizes the drawing buffer to CSS size x `devicePixelRatio`,
  scaled down to fit `window.__maxPixels` (4 MP default), times the optional SSAA factor, clamped at
  `__maxRenderPixels` (5.5 MP). `#canvas` displays at 100vw/100vh, so whenever the cap bites, the browser
  resamples the whole frame, GUI included, to the device pixels. A MacBook Air at 1440x900 CSS, DPR 2, needs 5.2 MP:
  the buffer is 0.88 of native, and every glyph, icon and 1-px frame line is upscaled by 1.14 by the compositor.
  A 4K monitor at DPR 1 (8.3 MP) gets 0.69.
- **GUI scale.** `window.__guiScale = renderW / cssW` (1.75 on that MacBook, 0.69 on the 4K monitor) is multiplied
  into `mScalingFactor` at boot (`windowmanagerimp.cpp:250-252`) and recomputed on every resize and SSAA change
  (`windowResized`, :1405-1418, `setScalingFactor`). MyGUI lays out in logical px = buffer / scale
  (`myguirendermanager.cpp:546`, int-truncated), so at a fractional scale element edges land between device pixels.
- **Fonts.** On the web `/mwdata` carries no `Fonts/*.fnt`, so all players use the TrueType fallbacks (MysticCards,
  DemonicLetters, DejaVu; `fsroot/openmw.cfg:60-62`). `FontLoader::loadTrueTypeFont` rasterises them once, at
  `Resolution = 70 * ceil(scale)` for the GUI and `70 * bookScale * scale` (truncated) for books and scrolls
  (`fontloader.cpp:377, 389`). The TODO at :326 says re-loading on a resolution change is not done. So when the
  scale changes after boot (the Options "Antialiasing" SSAA switch, which doubles `__guiScale`; dragging the
  window to a monitor with another DPR; browser zoom), text is drawn from a raster made for the old scale and
  bilinear-magnified up to 2x: visibly soft text, worst in books, where the glyphs are largest.
- **GUI textures** (icons 32x32, bars, compass, book and scroll art, the font atlas) are LINEAR min and mag with no
  mipmaps (`myguitexture.cpp:75-76, 107`). Above scale 1 they magnify (inevitably soft: vanilla art is small); at a
  fractional scale they magnify unevenly; below scale 1 (the 4K/DPR-1 case, or a user `scaling factor` under 1)
  they minify without mips, and thin glyph strokes and the compass needle alias and shimmer as it turns.
- **Cursor.** `createCursors` (`windowmanagerimp.cpp:2742`) builds 32x32 SDL colour cursors at the layout size,
  not scaled. In SDL2's emscripten backend a colour cursor becomes a CSS `cursor: url(data:...)` image (upstream
  source; the port is fetched at build, not checked against our build), which the browser shows at one image px
  per CSS px, so on DPR 2 it is upscaled by the browser. This matches the vanilla on-screen size; it is only soft.
- The inventory doll and race preview are covered by `ui-inventory-doll-hidpi-aliasing.md`, the world map by
  `ui-world-map-blocky-coast.md`.

## The improvement

- **HU1 (P2): native canvas, budget on the scene.** Keep the drawing buffer at CSS x DPR up to the 5.5 MP hard
  ceiling and apply what the 4 MP budget saved as `[Video] internal render scale` (the post chain already renders
  at `renderWidth() = mWidth * internal render scale`, `postprocessor.cpp:1123`, and upscales; the HUD stays native,
  `archive/perf-low-tier-laptops.md`). The scene costs the same pixels as today; text and HUD become pixel-exact,
  and `__guiScale` becomes the integer DPR on the common laptops (2.0 instead of 1.75). Above the hard ceiling
  (5K and up) keep today's clamp.
- **HU2 (P2): fonts follow the scale.** When `ceil(scale)` (or the book resolution) changes in `windowResized`,
  re-create the three TTF resources at the new resolution at a safe point (no text widget mid-layout: on window
  close or at the next menu open), or simply rasterise at `ceil(max reachable scale)` at boot (DPR x 2 when SSAA
  can be switched on), which costs atlas memory only.
- **HU3 (P3): pixel-snapped GUI.** Round unrotated quad corners to device pixels in the render manager's vertex
  path, or round the effective scale to a multiple of 0.25 when within 0.1 of one. Frames and bar borders stay one
  even device-pixel line.
- **HU4 (P3): GUI mips below scale 1.** Generate mipmaps (LINEAR_MIPMAP_LINEAR) for static GUI textures and the
  font atlas when `mScalingFactor < 1`; texel-exact at 1 and above, so nothing changes there.
- **HU5 (P3):** cursors at DPR via a 2x cursor image (`image-set`) in the page; the vanilla 32 px art upscaled
  once, offline-quality. Low value; do last.

## Cost

- HU1: the final composite and GUI draw at native px (a few hundred KB more framebuffer, +1.2 MP of a blit and GUI
  fill, well under 0.1 ms on the A750 and about 0.2 ms on an iGPU); scene cost unchanged. Within every tier's
  budget (`perf-budget.md`), so on for all tiers. Page edit plus a check that no other target is sized from the
  canvas instead of `renderWidth()`.
- HU2: font raster time on change (boot measures it as `__omwFontMs`), atlas memory x4 at 2x. HU3/HU4: zero per frame.
- Effort: HU1 about one agent-day with a DPR-2 screenshot scenario; HU2 one to two days (MyGUI resource swap);
  HU3-HU5 half a day each.

## Risk

- HU1: memory on 5 MP+ screens (default framebuffer grows, post targets do not); resize and SSAA paths must set
  the render scale and the buffer together. SSAA under HU1 becomes "render scale above 1" for the scene only.
- HU2: swapping a MyGUI font resource under live widgets; do it at a safe point. Multiplayer: none (local UI).
- Look: the same vanilla HUD, sharper. No added HUD element.

## Rebake, assets, licence

HU1 page only (plus the render-scale setting path, already engine-side); HU2-HU4 engine rebake. No assets, no licence.

## Priority

P2 for HU1 and HU2 (every HiDPI player reads text all session), P3 for the rest. Evidence pass: screenshots of the
inventory and a book at DPR 2 on a 1440x900 viewport, before and after, when a run can set the viewport.

## Implementation spec (pass 56, INDEX rank 7)

Read again on 2026-12-04 against `OpenTES3` (head 9752f43f7). One engine commit (HU1 + HU2 + HU4) and one
harness-only commit (the s1285 screenshot scenario). HU3 and HU5 stay P3 and are not specced.

### HU1: native canvas, the budget moved to the scene

- **Today.** `play/index.html` boot IIFE :2352-2394 computes `scale = min(1, sqrt(__maxPixels / (w*h)))`
  (:2358) and sizes the canvas by it; the resize handler :2420-2437 and `__omwSetSSAA` :2452-2469 repeat the
  formula. The engine already has a scene-only scale: `PostProcessor::renderWidth/renderHeight`
  (`mwrender/postprocessor.cpp:1123, :1134`) multiply by `[Video] internal render scale`
  (`settings/categories/video.hpp:33`, clamp 0.2-1). That setting belongs to the player (Options resolution
  tiers, `settingswindow.cpp:596`, and `?rs=` at index.html :3408), so HU1 must not overwrite it.
- **Change.**
  1. Page: compute `budgetScale` exactly as today, but size the canvas at `min(1, sqrt(__maxRenderPixels /
     (w*h)))` (native up to the 5.5 MP ceiling) and publish `window.__sceneBudget = budgetScale / canvasScale`
     (<= 1; 1 on every screen under 4 MP, so nothing changes there). Same three sites; factor the formula into
     one `omwCanvasPlan(cssW, cssH, dpr, ss)` returning `{rw, rh, guiScale, sceneBudget}` so boot, resize and
     SSAA cannot drift (today they are three copies). SSAA keeps today's meaning (canvas x ss under the 5.5 MP ceiling); where the ceiling
     bites, `__sceneBudget` absorbs the difference so the scene never exceeds the budget x ss.
  2. Engine: a web-only multiplier, not a setting: `float PostProcessor::sWebSceneBudget = 1.f` read in
     `renderWidth/Height` as `mWidth * internalRenderScale * sWebSceneBudget`; set from `engine.cpp`
     `createWindow` (:721-735, beside the `__renderW` read) by `EM_ASM_DOUBLE({ return globalThis.__sceneBudget
     || 1; })`, and on every resize by a new `omw_set_scene_budget(float)` export next to `omw_set_render_scale`
     (:1369) that calls the same dispatch (`processChangedSettings` with a synthetic `Video/internal render
     scale` change so `renderingmanager.cpp:1429` resizes the FBO chain).
  3. Check every target sized from `mWidth` rather than `renderWidth()`: `grep -n "mWidth\|getTraits()->width"
     mwrender/postprocessor.cpp mwrender/renderingmanager.cpp mwrender/water.cpp` and the WebGPU scene size
     (`wasm-build/webgpu/wgpu_scene.cpp`, the swapchain vs scene target). Anything scene-side must follow
     `renderWidth()`; only the final pass, the HUD camera and MyGUI stay at canvas size.
- **Rollback switch.** Page `?nativeui=0` (and `window.__nativeUi = false`) restores today's plan (canvas =
  budget, `__sceneBudget = 1`). One line in `omwCanvasPlan`.
- **Parity check.** At DPR 1 under 4 MP (the harness default 1280x720): canvas, `__guiScale`, `__sceneBudget`
  and every s989 frame number identical to the base bake (`__sceneBudget` 1 means the engine path is a multiply
  by 1). Unit: a new `server/test/canvasplan.test.ts` extracting `omwCanvasPlan` from index.html (the way
  `webgfxsettings.test.ts` reads the page) with table cases: 1280x720@1 -> 1280x720, budget 1; 1440x900@2 ->
  2880x1800, guiScale 2.0, budget 0.877; 3840x2160@1 -> 3127x1759 (5.5 MP ceiling), budget 0.85; ss 2 on
  1280x720@1 -> 2560x1440 (as today: SSAA still enlarges the canvas, capped by the ceiling), `?nativeui=0` -> today's numbers.
- **Measurement target.** s1285 (below) at 1440x900 CSS, DPR 2: `__guiScale` 2.00 (today 1.75), canvas
  2880x1800, HUD text edges one device pixel (the glyph-edge width metric below <= 1.3 px vs about 1.7 today).
  s989 at the same viewport, `MEASURE_AB_QUERY=nativeui=0`: frame p50 within +0.1 ms on the A750 (scene pixels
  equal; only the final blit and GUI grow). That fits every tier in `perf-budget.md`, so on for all.
- **Risks.** WebGL2 default framebuffer at 5.2 MP instead of 4 MP (+5 MB); the screenshot path
  (`omw_debug_screenshot`, harness shots) now returns larger PNGs; picking/cursor maths that assume
  canvas == scene size (grep `__renderW` users in index.html: the HUD layout at :9029 uses `__guiScale`, fine).

- **WebGPU audit (pass 129): HU1's split is correct on WebGPU, no extra change.** Traced on fdd482ff1:
  - Surface = the visible `#canvas` (`omw_webgpu.cpp` `kSurfaceSelector`); each frame `canvasSize()` reads its drawing
    buffer and `configure(w, h)` reconfigures on a change (:189, :509). SDL sets that buffer on resize
    (`omwRouteGlContext` only moves the WebGL context to the hidden canvas), so the surface and `mWidth` both follow
    HU1's native `rw x rh`.
  - Scene size: the bridge's `postSceneConfig` (`osg_wgpu_bridge.cpp` :3709) takes `pp.renderWidth()/renderHeight()`,
    which include `sWebSceneBudget`; `beginPostScenePass` builds the post targets (`ensurePostTargets(cfg)`) and the
    pass viewport from that, and MSAA (`planMsaa`) applies to those targets only. omwfx render targets are sized from
    the same `cfg` (`recordPostCanvas`, dirty attachments).
  - Scene to surface: the last omwfx pass targets the surface (`t.surface = true`, no viewport, so the full
    `surfaceWidth x surfaceHeight`) with a fullscreen triangle in normalised UVs; with post off or a missing module,
    `presentPostScene` -> `wg_post encodeBlit`, a fullscreen triangle with a linear sampler. Both upscale the budgeted
    scene to the native surface, as GL's final pass does. The GUI pass is the surface at full size.
  - The only scene-on-surface path is a camera without a PostProcessor (`beginPostScene` returns false); the engine's
    main camera always carries one, and GL has the same rule, so parity holds.
  - Cost on WebGPU beyond pass 128's: the browser's swapchain textures at 5.2 MP (about +5 MB each, 2-3 of them), and
    the warm canvas grab (`wg_readback.cpp`, at most every 120 frames, only after a first `glReadPixels`) copies the
    native canvas (2880x1800: 20.7 MB instead of 16 MB). Screenshots and save thumbnails are native size, as on GL.
    No per-frame change beyond the larger blit and GUI fill.

### HU2: fonts rasterised for the largest scale the session can reach

- **Today.** `FontLoader` gets `mScalingFactor` once (`windowmanagerimp.cpp:268`); TTF resolution is
  `70 * ceil(mScalingFactor)` (`components/fontloader/fontloader.cpp:377`) and the book font
  `70 * bookScale * mScalingFactor` (:390-391). The scale changes later in `windowResized` (:1413-1416) and the
  fonts do not (TODO :326).
- **Change (simple form, no live swap).** Page publishes `window.__guiScaleMax` = the `guiScale` `omwCanvasPlan`
  would give with ss = 2 (the most the Options AA switch reaches), clamped to 2 x DPR. `WindowManager`
  constructor (:251) reads it beside `__guiScale` and passes `fontScale = gui scaling factor * max(__guiScale,
  __guiScaleMax)` to `FontLoader` instead of `mScalingFactor` (web only, `#ifdef __EMSCRIPTEN__`). MyGUI draws
  the glyphs at layout size from the larger raster (minified, see HU4 for the mips that keep that clean).
  A monitor/zoom change past `__guiScaleMax` still goes soft: logged once (`[gui] font raster for X, now Y`),
  left for a later live-swap item.
- **Rollback.** `?fontmax=0` makes the page publish `__guiScaleMax = __guiScale` (today's raster).
- **Parity.** At scale 1 with SSAA unreachable (`__guiScaleMax == 1`) the resolution strings are the same as
  today; a host test in `server/test/canvasplan.test.ts` for `__guiScaleMax`; `__omwFontMs` (boot font time)
  reported by s1285.
- **Target.** s1285 shot `journal-ss2` (after `__omwSetSSAA(2)`): glyph-edge width within 0.2 px of the
  `journal` shot (today about 2x wider); `__omwFontMs` + <= 40 ms at boot; font atlas memory x4 at most
  (a few MB).
- **Risks.** Larger atlases on low-memory iGPUs: cap `fontScale` at 4 and at `GL_MAX_TEXTURE_SIZE`/glyph count;
  low tier keeps `__guiScaleMax = __guiScale`.

### HU4: mips for GUI textures below scale 1, and for the downscaled font atlas

- **Today.** `components/myguiplatform/myguitexture.cpp:75-76` (createManual) and :107 (loadFromFile) set
  LINEAR/LINEAR, no mips. Note: the 142 inventory icons and 97 menu textures are exactly the single-level DXT
  files OT3-1070 left out on purpose (`Resource::buildsMissingMips` refuses `icons/`, `menu_*`): their pixels
  stay untouched; HU4 only changes how they are filtered.
- **Change.** When `RenderManager::getScalingFactor() < 0.99` or the texture is a font atlas made at a larger
  scale than it is drawn (HU2), set `MIN_FILTER = LINEAR_MIPMAP_LINEAR` and `setUseHardwareMipMapGeneration
  (true)` for uncompressed images; DXT GUI images go through the decode path of OT3-1070's
  `s3tcdecode.cpp` first (a GUI-only flag, not the world path rule). At scale >= 1 nothing changes
  (texel-exact).
- **Rollback.** `[GUI] web gui mipmaps` (default true), page `?guimips=0`.
- **Parity.** Scale >= 1: identical s1285 shots (byte-equal HUD region). Below 1 (a `MEASURE_WINDOW` 3840x2160
  DPR 1 pass of s1285): the compass and icon region's frame-to-frame change while turning drops.

### Rebake and order

HU1 page + one engine export, HU2/HU4 engine: one engine rebake, no peer, no assets. Land HU1 + HU2 together:
HU1 makes `__guiScale` an integer on common laptops, which HU2's `ceil` then matches.

### s1285 (new, harness-only): the HiDPI screenshot set

The harness can only emulate DPR for tablets today (`harness-input.mjs:101` `tabletEmulation`, `mobile: true`,
touch on). Add `opts.dpr` to `mp-harness.mjs` beside `opts.tablet` (:872-882): one
`Emulation.setDeviceMetricsOverride { width, height, deviceScaleFactor, mobile: false }` before load, no touch.
New `wasm-build/mp-scenarios/s1285-hidpi-ui.mjs` (id free; MEASURE_ON only; retail; TEST_HOOKS engine):
`S1285_VIEWPORT=1440,900`, `S1285_DPR=2`, passes `S1285_QUERIES` (default `,nativeui=0`), per pass: Seyda Neen
`street` pose at noon, shots `hud`, `inventory` (key I; the doll for ID1), `journal` (key J: book font), then
`__omwSetSSAA(2)` and `journal-ss2`, `inventory-ss2`. Records `__guiScale`, `__guiScaleMax`, `__sceneBudget`,
canvas size, `__omwFontMs`, `__omwTexStats`; per shot a glyph-edge width (mean 10-90% rise of dark-to-light
transitions in the HUD text boxes) and the doll box's stair-step count (`edge-aa.mjs` hard steps). Unit test
`server/test/hidpiui.test.ts` for the metric. FAILS only on a pass whose switches did not take or a non-scene
frame; the look is for a person. About 12 minutes, about 60 MB of PNGs.

**Re-checked at 84a1a3eba (pass 96).** Engine refs (`windowmanagerimp.cpp`, `myguirendermanager.cpp:546`, `postprocessor.cpp:1123/:1134`, `renderingmanager.cpp:1429`, `fontloader.cpp:377`, `myguitexture.cpp:75-76`, `video.hpp:33`, `settingswindow.cpp:596`) hold. Page refs moved about +88 (boot IIFE) and +128 (settings writer) and are updated above: boot IIFE 2352-2394, `scale` 2358, resize handler 2420-2437, `__omwSetSSAA` 2452-2469, `?rs=` 3408, HUD layout 9029. Tonight's merges: OT3-1555's engine-watch reload now waits for a settled session; a HU1 re-raster on a scale change is not a reload and does not interact. OT3-1549's boot marks sit before the canvas sizing and do not read `__renderW`. OT3-1546/1548: page switches written in the settings block, none touch the canvas or GUI scale. OT3-1538: none.

**Pass 128: HU1 is a ready diff**, `~/opentes3-work/gfx-diffs-combined/rank7-hidpi-hu1.diff` (seventh patch in `APPROVE-PATCHES.md`). As specced, plus: the export dispatches only once the World exists, and a resize keeps the SSAA factor. HU2/HU4 still spec only.

## What a player still sees, and what was done on 2026-12-24 (OT3-1521)

Read and counted, not seen in a browser. Nothing of this ticket was in a build before: the commit in the release (575cd88d8)
is the judgement below, a note.

| screen, maximised window | drawn, share of the screen's own pixels | text and world |
|---|---|---|
| up to 4 megapixels, 100 % and no zoom | all | sharp |
| up to 4 megapixels at 125 / 150 / 200 %, or with a zoom | all, **but often one pixel too many or too few** | **soft round the middle: mended, below** |
| 2880x1800 at 200 % (4.8 MP), MacBook Air (4.55), MacBook Pro 14 (5.1), 3440x1440 (4.5) | 0.91, 0.94, 0.88, 0.94 | all of it a little soft: `?fullres=1`, below |
| 4K at 100 / 150 / 200 / 300 % (7.8 MP) | 0.72 | all of it soft; 0.84 with `?fullres=1` |

- **Low or high, Chrome or Firefox:** the same size rule, so the same text. The steps of the picture's resolution touch the
  world only. The two browsers round `innerWidth` differently, so the pixel too many comes at other window sizes.
- **Zoom 110 %:** the canvas keeps its pixels, the menus grow by a tenth. Changed in play, the letters stay as made at the
  start (HU2): made for the next whole scale, so only a zoom past that (100 to 110 % on an ordinary screen) enlarges them.
- **At 125 and 150 % the letters are made twice as large and drawn at 0.63 and 0.75 of that:** even, not pixel-sharp.

**1. The pixel too many (page, on).** The canvas's size was `innerWidth` times the ratio, and `innerWidth` is a whole number.
2560 pixels at 150 % are 1706.67 CSS pixels; the page made 2561 (or 2559) of them and the browser squeezed the whole picture
by one: at the edges nothing, in the middle half a pixel, where a line one pixel wide becomes two grey ones. In Chromium it
hits, in each direction, about one size in five at 125 %, one in three at 150 %, every odd one at 200 %. The page now asks the
canvas's own box (`omwScreenBox`), which has the fraction. Same memory, same speed. `screenpixels1521.test.ts`.

**2. `?fullres=1` (page, off).** A card of its own or an Apple chip, on high, draws up to 5.5 megapixels instead of 4: world and
interface together, so the edge anti-aliasing is at home and HU1's fault does not come up. Up to 37 % more pixels to
draw for them, about 25 MB more canvas buffers, and about 110 bytes a pixel in the scene's own targets (up to 160 MB). Built-in
graphics, unknown cards, mid and low keep 4 megapixels whatever the address says. It can go on for them once a timing on such a
card stays inside the budget (`perf-budget.md`: high +2 ms). Before that `omwGpuClass` has to
be looked at: it takes MX and GT chips and some AMD graphics inside a processor for a card of its own.

**Pictures needed** (each on WebGPU, once in Firefox): a book page, the inventory, a conversation, the world map, at
2560x1305 and 150 %, before and after, and cut out of the MIDDLE of the picture at 1:1; the same four and a roof line against
the sky at 1440x790 and 200 %, with and without `?fullres=1`.

**Left:** HU1 for everybody else (needs the edge anti-aliasing at the scene's size first), HU2, HU3 and HU4 (engine).

## Judged on 2026-12-22: HU1 does not ship yet (OT3-1521)

HU1's result was made with an engine that is already built (hotfix 13's): `__maxPixels = 5500000` and `?rs=0.878` give the
same canvas and the same scene size as the draft does. Chromium 159, WebGPU, Intel Arc, low tier, Seyda Neen, 1440x900 at
DPR 2, the same picture with and without:

| | today | with HU1 |
|---|---|---|
| canvas / scene | 2530x1582 / 2530x1582 | 2880x1800 / 2529x1580 |
| HUD, menu, options window | - | same sizes, same places |
| options text | slightly soft | a little crisper and brighter, seen at 3x enlargement |
| the big menu words, HUD icons | soft (small vanilla pictures) | hardly any difference |
| **edges of the 3D world** (roof against the sky) | even | **harder, uneven steps** |
| textures and buffers the page counts | 201 MB | 218 to 219 MB |

- **Why the world gets worse.** Edge anti-aliasing is the last pass and draws to the canvas. With the scene smaller than the
  canvas it searches for edges in a picture it is scaling up in the same step. The same must hold today for the
  resolution steps in Options and for the lighter steps after a full graphics card; not looked at.
- **What it costs beyond the count.** The browser's own canvas buffers, WebGPU's and the hidden WebGL one's, grow by the same
  30% of pixels, about 25 MB together (an estimate). Screens up to 4 megapixels pay nothing: the numbers are the same.
- **4K at DPR 1** goes from 0.69 to 0.81 of the screen's pixels only: the 5.5 MP ceiling stays, so text is still scaled there.
  The engine used here has not OT3-1892, so its 4K picture says nothing about today's head.
- **Moving between screens, zoom, a resized window:** the draft goes through the one resize path, which since finding 1318
  also hears a change of ratio the browser does not announce. Fonts stay as they were made at the start (HU2).
- **Before it lands:** (1) edge anti-aliasing at the scene's size, then one linear blit to the canvas, only while the two
  differ, on both renderers; (2) `s1712` asks for post targets of the canvas's size: it must ask for the scene's;
  (3) the pair on a real bake, at DPR 2 with a journal page and a roof line in the picture (s1285 above, or s2136, both
  unwritten); (4) Firefox.
- **Draft:** `rank7-hidpi-hu1-r4.diff`: r3 plus a live off switch (`[fx] off = ["nativeui"]`, taken over at the first frame).
  canvasplan 8/0, fx-killlist 7/0, canvasclamppage 1/0, canvasoneowner 8/0; not compiled again.
