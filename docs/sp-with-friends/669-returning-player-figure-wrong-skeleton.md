# 669: a returning player's figure in the inventory window stood on another race's skeleton

- **Where:** `openmw/apps/openmw/mwmp/luabindings.cpp`, `mp.applyChargen`.
- **What:** the figure in the inventory window is built once, on the skeleton and at the height of the race the
  player has at that moment. The race menu builds it again after it sets the race. A returning online player
  gets their race, sex and face from the server at every join, and nothing built the figure again.
- **What the player sees:** after every relog the figure has the build and the height of the character the game
  starts with. A Khajiit or Argonian has no tail and misplaced feet. The body in the world is right.
- **Live** (2026-12-11..22): six online sessions with `Error adding NPC part: Can't find attachment node Tail` and
  `RigGeometry did not find bone bip01 r toe0`, once each, 10 to 100 s after the boot. Other races log nothing.
- **Reproduce:** create a Khajiit online, reload the page, join, open the inventory.
- **Who:** every returning online player whose race or sex is not the starting character's. **Severity:** medium.
- **Fix:** the restore builds the figure again after it sets the race, as the race menu does.
- **Proof:** `server/test/restoredfigure.test.ts` failed first; it reads the source. That this is the cause of the
  live lines follows from the code and their timing; it was not reproduced in a browser. Needs an engine rebake.
  OT3-2042. Scenario s1911 (`wasm-build/mp-scenarios/s1911-restored-khajiit-figure.mjs`), unrun.
