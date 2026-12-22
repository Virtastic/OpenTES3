# 1093: one unreadable line in the stored settings and the game never started again

- **Where:** `play/index.html` (`omwReadableSettings`, called in `onRuntimeInitialized`); the readers are
  `openmw/components/settings/parser.cpp` and `settings.cpp`.
- **What:** when the `settings.cfg` kept in the browser held one line the engine cannot read (cut in the middle, a section
  without its bracket, the same setting twice, a word where a number belongs), every later start stopped on the loading
  screen, for good and without a word. The desktop player gets a message and can delete the file. In the browser there
  is no file to delete, and clearing the site's data takes the saves with it.
- **How to reproduce:** put `[Video]\nantiali` into `/omwsp/demo/config/openmw/settings.cfg` in the browser's store, start the
  demo. The console has "Fatal error: Error on line 2 in ...", the page stays at "Loading Morrowind".
- **Who:** any player whose settings file is damaged once, online too. How often that happens is not known: a file cut
  short the way finding 1089 describes for a save is one way; no such report was found.
- **Severity:** high for whoever it hits, rare.
- **Fix (OT3-2388, page only):** before the engine starts, the page drops the lines the engine would refuse and keeps all
  others; the game's defaults take their place.
- **Checked, no defect:** broken key bindings (`input_v3.xml`), effect settings (`shaders.yaml`) and Lua storage: the game
  starts with the defaults of that file.
- **Proof:** `server/test/spbrokensettings.test.ts` (failed first; the engine's parser, line for line, must accept what the page
  leaves). In headless Chromium 159 with the files above: no start before, a start after.
