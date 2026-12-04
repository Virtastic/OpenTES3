# The inventory doll: fixed 512x1024 render, stretched and aliased on HiDPI (OT3-1065, pass 51)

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
  runs `antialiasing = 0` (`settings-default.cfg:676`; AA is the post-process edge pass, `play/index.html:3554`), which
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
