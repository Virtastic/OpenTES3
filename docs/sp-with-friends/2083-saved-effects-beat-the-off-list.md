# 2083: a list of effects saved in the F2 window won over the server's off list and over the lighter start

- **Where:** `postprocessorhud.cpp` `toggleTechnique` (`saveChain`), `postprocessor.cpp` `loadChain`, `play/index.html` (the mount
  of the player's store).
- **What:** F2 opens OpenMW's own window of screen effects. Each effect switched there saves the whole list in the player's
  settings, and from then on that list is used at every start instead of the page's. So it also won where the page takes an effect
  away: by the server's `[fx] off` list, which is there to switch off an effect that breaks something, and by the lighter start
  after the graphics memory ran out. In play the engine drops ambient occlusion and god rays by itself; the next, lighter start
  brought them back.
- **Who:** the player only, after one use of the F2 window, online and in single player. **Severity:** medium: rare, but it takes
  away the remedy exactly where an effect does harm.
- **Fix (OT3-3183):** at the start a saved list with an effect in it that is off goes, and the page's own list holds. Bloom goes
  with the bright scene (`hdr`) as well, as in the page's own rule. Any other saved list stays.
- **Not changed:** a saved list also hides effects that a later release switches on. That is the player's own choice, and the F2
  window shows it.
- **Proof:** `server/test/savedchain2083.test.ts` (three tests, all failed before). Read in the code, not reproduced in a game.
