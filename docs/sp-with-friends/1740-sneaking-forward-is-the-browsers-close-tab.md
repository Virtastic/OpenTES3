# 1740: sneaking forward is Ctrl + W, and the browser asks whether to close the tab

- **Where:** default keys (`openmw/apps/openmw/mwinput/bindingsmanager.cpp`: sneak = left Ctrl, forward = W).
- **What:** in a window, Chrome, Edge and Firefox on Windows and Linux keep Ctrl+W, Ctrl+T, Ctrl+N and (Chrome, Edge) Ctrl+Tab for
  themselves; a page cannot stop them (Chromium `browser_command_controller.cc`, Firefox `browser-sets`, "reserved").
  So a sneaking player who walks forward gets the browser's "Leave site?" question, sneaking and Rest (T) opens a
  new tab. The page's question (`beforeunload`) saves the session, but not the moment.
- **Who:** everyone on Windows and Linux who sneaks with the default keys. Not on a Mac (Cmd+W there). **Severity:** high.
- **What helps today:** Options > Scripts > OpenMW Controls > Toggle Sneak (off by default); another key for sneak;
  full screen from the browser's menu in Chrome and Edge (there the page gets Ctrl+W). F11 does not go to full screen,
  because the game takes the key (it hides the HUD, as on the desktop).
- **How found:** by reading the browsers' sources; a headless browser has no such shortcuts, so it was not seen live.
- **Mended for everybody (OT3-2804, the maintainer, 2026-12-24, who lost a game to it; page only, tests not run, not played):** the page
  puts Sneak on C in the stored keys before the engine reads them, once (`omwSneakOnC`; the file `sneak_on_c` is the mark), unless C
  does something else for that player. Whoever puts it back on Ctrl in Options keeps it. `sneakkey1740.test.ts`.
- **Left for the next engine build (4ca70ee17 on ot3-january):** "Reset Controls" still gives Ctrl, and the text of Toggle Sneak says so.
