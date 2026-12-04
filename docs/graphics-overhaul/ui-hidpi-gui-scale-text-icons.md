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
