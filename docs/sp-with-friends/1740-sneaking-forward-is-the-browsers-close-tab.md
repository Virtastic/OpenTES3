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
- **Open (OT3-2804), a decision for the maintainer.** Possible: (a) Toggle Sneak on by default in the browser on Windows and
  Linux, for players who never set it: Ctrl is then tapped, not held (recommended); (b) F11 left to the browser while the
  page is not full screen; the HUD key would then need another place; (c) leave it as it is.
