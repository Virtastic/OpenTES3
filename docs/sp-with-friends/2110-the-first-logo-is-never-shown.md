# 2110: single player: the first of the two logos is fetched and never shown

- **Where:** `openmw/apps/openmw/engine.cpp` (`prepareEngine` and `go`: `Movies_Company_Logo`, `Movies_Morrowind_Logo`); `play/index.html` (`BOOT_MOVIES`).
- **What the player sees:** the title menu begins with the game's own logo. The original shows the company's before it.
- **Who:** single player with the retail files, from the title menu. Online there are no logos. **Severity:** low.
- **Root cause:** the desktop plays the first logo to its end, loads the game data and plays the second. In the browser both are asked for in one call without a
  frame in between, and the second takes the place of the first. The page fetches the first (4.6 MB) all the same.
- **Fixed (OT3-3221, January, not run):** the browser no longer asks for the first logo and the page no longer fetches it: 4.6 MB less before the
  title menu, and the player sees what they saw before. Playing both would add about 16 s to every start through the title menu; it is one line
  in `engine.cpp` and one name in `BOOT_MOVIES` if it is ever wanted. The desktop still plays both.
- **How sure:** read, not seen. Plane OT3-3221.
