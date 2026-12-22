# 828: a tab nobody looks at drew the whole world 21 times a second

- **Where:** `openmw/apps/openmw/engine.cpp` (`Engine::frame`), both renderers.
- **What a player sees:** nothing in the game; the computer stays warm and loud and the battery drains while the game is
  behind another tab or minimised.
- **Cause:** since OT3-504 a worker paces a hidden tab, so that the world and the connection go on. The engine drew each
  of those frames; its comment still said that a hidden tab stops ticking.
- **Who:** everyone who leaves the game open in the background. Live, 2026-12-10 to 12-22: 4,726 of 13,531 WebGPU
  windows of 5 s are marked hidden, in 27 sessions, up to about 105 minutes at a stretch: 21 frames a second, 335 draws a frame.
- **Severity:** medium.
- **Fix (OT3-2157, engine rebake):** while the page says it is hidden, one frame a second is drawn; the rest of every
  frame goes on (world, scripts, sound, connection). Not zero, because MyGUI frees a widget's textures only when it
  draws. The pictures that are drawn once (minimap tiles, the world map, the inventory doll) keep their frame until one is
  drawn. The first frame after the return is a full one.
- **What counts as hidden:** `document.hidden`: another tab in front, a minimised window, and a covered window where the
  browser reports it. A window that is only partly covered, or beside the one in use, is drawn as before.
- **Off switch:** `globalThis.__omwDrawHidden = true`.
- **Proof:** `hiddendraw.test.ts` (failed first). Scenario s2095 counts the frames drawn behind another tab and after the return;
  it has not run yet.
