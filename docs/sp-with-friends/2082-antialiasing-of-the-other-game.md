# 2082: antialiasing chosen in one game was used in the other, where Options said Off

- **Where:** `play/index.html`: the canvas size at the start, `__omwSetSSAA`, the mount of the player's store.
- **What:** antialiasing in the browser means drawing the picture larger and shrinking it. The page kept that factor once for the
  whole site (`opentes3_ss`), while Options keeps its choice per game: Morrowind Online and single player have their own stores.
  Chosen as 2x online, it was used in single player as well, up to four times the pixels, where Options said Off. Picking Off there
  changed nothing, because the setting was Off already; one had to pick 1.5x and then Off. `?resetcfg=1` left the factor as well.
- **Who:** a player of both games on the same browser, and anybody who resets their settings. **Severity:** low; on a weak machine
  a slow game for no visible reason.
- **Fix (OT3-3174):** when the store is read, before the engine makes its window, this game's own setting decides. A store that
  could not be read says nothing. `?ss=N` in the address now holds for its own start only; before, it stayed until the next
  choice without Options showing it.
- **Proof:** `server/test/ssaapergame2082.test.ts` (four tests, all failed before). Not tried with the game itself.
