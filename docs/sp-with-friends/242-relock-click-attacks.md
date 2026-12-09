# 242: the click that takes the pointer lock back after Esc also swings or activates in the game

- **Where:** `openmw/apps/openmw/mwinput/mousemanager.cpp` (`mousePressed`/`mouseReleased`),
  `play/index.html` (canvas input).
- **What:** in gameplay, Esc (or Alt+Tab) releases the browser's pointer lock; the browser eats the
  key, so the game stays in gameplay with a free cursor. SDL's emscripten mousedown handler
  re-requests the lock AND sends the button to the game, so the click to get back in is an attack
  on whoever stands in front (a guard: a crime and a bounty; a friend: a hit) or an activate.
- **Reproduce:** windowed, in gameplay facing an NPC, press Esc, click the canvas: the weapon swings.
- **Who:** every browser player, and the friend or NPC in front. Desktop assumption broken: a desktop
  window has no lock to lose.
- **Severity:** medium (an unintended crime or hit on a friend).
- **Root cause:** the click is both the lock re-grab and a game input. The page's own relock helper
  reads `Module.__omwWantsMouseLock`, which nothing sets (dead; SDL does the re-request).
- **Fix (OT3-1704):** the page counts canvas mousedowns that arrive with no lock held (capture phase,
  before SDL). The engine takes one per press, always, and in relative-mouse (gameplay) mode drops
  that press and its release. Menu clicks (cursor mode) are untouched.
- **Proof:** `server/test/relockclick.test.ts` (fails before). Engine C++ + page: engine rebake.
