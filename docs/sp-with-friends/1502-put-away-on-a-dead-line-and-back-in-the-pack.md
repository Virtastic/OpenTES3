# 1502: put away, dropped or sold on a dead line: back in the pack, and there as well

- **Where:** `openmw/files/data/scripts/mp/reconcile.lua` (`withStoredPack`).
- **What the player notices:** they take two rings from a chest, and the line dies. They lay one ring back, or drop it. When the line is back the ring lies where they put it
  and is in the pack too. Taken on the dead line instead, it vanishes from the pack for good.
- **Who:** whoever moves a thing twice around a short loss of the line, the first time heard and the second not. **Severity:** high, rare.
- **Root cause:** a page that was only cut off keeps its own pack, except for the things the server had moved itself: those are set to the
  server's count (OT3-278). What the page did after that and nobody heard is not in that count. The page set the count first and then said the put again.
- **Fix (OT3-2724):** the unheard takes, puts, drops and a trade's gold are added to the count before it is set, as a line's gifts are since finding 1384.
- **Proof:** in the Lua runner "finding 1502" (6 rings and 400 gold before, 3 and 405 after); on the wire "taken, then laid in the chest unheard", "taken, then dropped
  unheard" with the page's rule as it was (`OMW_OLD=warm`: 7 of 6, 203 of 200).
  In a browser: s2191 (a ring put into a chest), passed on `65b8c54f`, 24 December, 10:52 UTC; dropped or sold is not in it.
- **Needs:** an engine rebake.
