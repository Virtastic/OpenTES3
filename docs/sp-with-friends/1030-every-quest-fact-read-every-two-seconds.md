# 1030. Every two seconds the server read every quest fact of everybody online, twice

- **Where:** `server/src/phase/fork.ts` and `escort.ts`, `sweep()`: the pass that finds fights and walks that are over.
- **Who is affected:** everybody online, more with each player and with each hour people have played.
- **Severity:** high with 200 players or more in long games; nothing to notice with a few.
- **Ticket:** OT3-2769.

## Cause

A character's changes to the world are kept by cell. A handful of them name a running fight or an NPC walking with them.
To find those that are over, both passes went through all cells of all characters online, every two seconds. A long game changes
several hundred cells, and since finding 1456 there may be up to 2,048.

Both passes together for 256 characters, measured alone (no server around it, busy laptop, 3 changes in each cell):

| cells changed per character | one pass over everybody |
|---|---|
| 30 | 16 ms |
| 200 | 68 ms |
| 1,050 (all the retail game can fill) | 470 ms |

For that long the server does nothing else: nobody moves, no blow lands. The script classes have no part in it.

## Fix

The player store keeps the cells that hold such a fact. A change marks its cell, and the next question looks only there. The list
belongs to the character's facts as an object: when they are loaded, restored or replaced as a whole, it is made anew.

## Proof

`server/test/namedfacts1030.test.ts`:
- 4,000 random changes, with replacements as a whole and a reload: the list says what a walk through everything says.
- 256 characters with 60 cells each: twenty passes look into no cell at all, and one fight that is over is found by
  looking at its own cell only. Fails on the old way of asking (30,720 looks in the first pass, not 15,360).

The fork and escort tests pass unchanged. Server rebuild.
