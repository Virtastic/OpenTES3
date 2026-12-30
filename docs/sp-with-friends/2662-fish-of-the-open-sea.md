# 2662: the fish of the open sea: every page made its own, which stood still, and the simulator's never fitted the players

- **Where:** `openmw/files/data-mw/scripts/omw/cellhandlers.lua` and the copy of it the page packs, below
  `fsroot/resources/vfs-mw` (OpenMW's own script, not one of ours).
- **What:** the first time a game comes to a stretch of sea that the game files do not have, it puts up to ten creatures of
  the list `h2o_all_lev-2` there. In our world every page did that for itself as well as the simulator. Nobody simulates
  what a page made: those fish stand still in the water, no blow counts on them, no friend sees them, and each login makes
  others. The simulator's own fish, the real ones, were picked at the level of its idle body (1): never a dreugh
  (level 3), whoever was swimming there.
- **How to reproduce:** swim or fly out past the last island, with a friend; compare the fish. (Read in the code, not seen.)
- **Who:** whoever leaves the map's edge: 243 such cells lie next to the ones the files have. **Severity:** low.
- **Root cause:** the class of the idle body, in Lua: `world.players[1]` is asked for a level; and the
  rule "a page rolls no creature" (levelled lists, summons) was not known to this script.
- **Fix (OT3-3625):** a multiplayer page makes none; the simulator asks for the level a levelled list of that cell would
  roll at (new `mp.spawnLevelIn`, the same `nearestAvatarLevel`). Single player as it was.
- **Left as it is:** killed fish come back only when the simulator starts anew; in the original, never.
- **Proof:** 5 checks in the Lua runner (single player, page, simulator, nobody there); run green on 27 December. Not played.
  Second reader: yes. To be looked at when it is played: that the simulator's fish are there at all; a page's own may have
  hidden their absence until now.
- **Needs:** an engine rebake and a peer rebuild.
