# 2153. One script value too many in a place, and none of them was sent

- **Where:** `server/src/core/worldstate.ts` (`cellStateBody`, `rehomeMemberVars`), `server/src/core/quests.ts` (`storeMemberVarNow`).
- **Who is affected:** everybody in a place whose record holds 2000 script values. Not seen live: no `world.cell_map_full` in nine days.
- **Severity:** low today, medium on a world that is never emptied (finding 2053 is how a place gets there).
- **Ticket:** OT3-3270.

## What

A place keeps at most 2000 values of the scripts of its people and things, the ones that belong to everybody. Three things happened at that number:

1. An actor who walked in brought his values with him, five into a place that held 1,999. With 2,004 the place's record was over the limit, and then **none**
   of the 2,004 went out, to a new simulator or to a player, and the log said nothing. After the next restart of the simulator every script there began from its start.
2. If the place was full already, his values were refused there and deleted where he came from: his script forgot everything.
3. Creatures that had gone kept their values, so the next new value of a quest was refused for them.

## Fix

1. What goes out is cut to 2000, whole rows, the game's own people and things before creatures made on the way. The log says `world.cell_vars_trimmed`.
2. Whoever walks in brings his values, whatever the place holds. They exist already, so nothing grows.
3. A full place first forgets creatures that are no longer there (`world.cell_vars_swept`). This also clears what was left from before finding 2053.
   Gone means that no loaded place has them. A creature's row can stay behind in the place it came from (its crossing was refused, or the place it went to
   holds 2000 things), and it still lives then. Found by the second reader. A row left behind in a place that is not loaded would still be missed.

## Proof

`cellvarsgap2153.test.ts`: a creature that lives keeps its values, in an ordinary crossing and in both cases where its row stays behind (those two were red
with "no row in this place"). `cellvars2153.test.ts`, both tests on a real server with a stand-in simulator; without the fix both are red (0 of 2,004 values sent; the quest's value never kept). Neighbours green: membervarshome, membervarleft, oldlocals818,
memberstored1162, memberwrites, worldstate.

Server only.
