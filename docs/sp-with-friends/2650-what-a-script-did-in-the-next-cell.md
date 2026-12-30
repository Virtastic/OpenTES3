# 2650: a script's steps were forgotten if its player stood in the next cell

- **Where:** `openmw/files/data/scripts/mp/quests.lua` (`armOwnCellWatches`, now also `armNearCellWatches`). With script classes on, so since the Christmas release.
- **Seen:** not in a run; found by reading (OT3-3575). The same cause was named under [1475](1475-arrived-before-he-was-there.md) ("left: a page closed in the next cell") and mended there for the same login only.
- **What:** outdoors the engine runs the scripts of the nine cells around the player. The page filed what they remember for the one cell the player stands in. A step taken while the player was in the
  next cell reached the server only if they entered the script's own cell later in the same session. Otherwise the next login began with the older number.
- **What the player notices:**

| Script | Quest | After a login |
|---|---|---|
| `lookoutScript`, a marker at the lighthouse; the walk it leads is one cell further north | `MS_Lookout`, Seyda Neen | whoever came down before the walk was over, and has not reported yet, has Fargoth set out again from an older step, by day too |
| `trackerScript`, a marker beside the edge of its cell | `BM_BearHunt1` | the hunt stands at an older scene; the repair at the login (2126) puts right the cases it can prove |
| `lucan_ostorius`, a marker in Ald'ruhn | `MV_ThiefTrader` | he does not know any more that the player has left the town: that can only happen outside his cell |
| the first spriggans, settlers | Raven Rock | a step older, if the player did not come close again |

- **Who:** everybody, alone too. **Severity:** medium. No quest is known to stop for good by it, other than what 2126 repairs.
- **How to see it:** follow the walk from the shore, reload the page in the town before it is over, and compare the marker's `walkstate`.
- **Fix:** the page looks at the eight cells around it as well: one cell a second, at most eight scripts in each (what stands there once comes first), each asked every other second.
  - Only a cell the engine already holds is looked at. Its list is kept as long as its objects are the same, and is made anew at most every 30 seconds.
  - As in the own cell, nothing goes out before the server's record of that cell is here.
  - By a count over the retail files, no place has more than 18 such scripts around it that are not scenery, and six of them with a timer (Raven Rock). The server takes 20 reports a second.
- **Left:** a page that is closed loses the last two or three seconds, as it does in its own cell. For two seconds after a border
  the cells around are not looked at, since the server may not know yet where the player is. Who crosses two borders within some
  seconds can still have a step refused; it is filed again only once the script changes that number again.
  `rolfScript` (the Ristaag's morning) is left out from next door: a night that is filed and over at the next login ends the hunt.
  In his own cell it is filed as before; that is finding 2651. Who lost a step before the fix starts from it once more.
- **Proof:** Lua runner, "finding 2650". **Written, not run**, neither with the fix nor without it. Not played.
- **Needs:** an engine rebake (client Lua).
