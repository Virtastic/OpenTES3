# 2110: single player: the first of the two logos is fetched and never shown

- **Where:** `openmw/apps/openmw/engine.cpp` (`prepareEngine` and `go`: `Movies_Company_Logo`, `Movies_Morrowind_Logo`); `play/index.html` (`BOOT_MOVIES`).
- **What the player sees:** the title menu begins with the game's own logo. The original shows the company's before it.
- **Who:** single player with the retail files, from the title menu. Online there are no logos. **Severity:** low.
- **Root cause:** the desktop plays the first logo to its end, loads the game data and plays the second. In the browser both are asked for in one call without a
  frame in between, and the second takes the place of the first. The page fetches the first (4.6 MB) all the same.
- **Not fixed: a choice for the maintainer.** (a) Play both, as the original does: 16 s more before the menu, each ended by Escape or a click.
  (b) Leave it, and stop fetching the first. Recommended: (a), after Christmas, because every single player run through the title menu gets longer.
- **How sure:** read, not seen. Plane OT3-3221.
