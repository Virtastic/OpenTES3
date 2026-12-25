# 1758: one script moves seven people at once, and its player was marked for it

- **Where:** `server/src/core/worldstate.ts` (`actorEvent`, the `position` part of `ActorAI`).
- **Who:** who reports the murder of Baslod in Raven Rock (Bloodmoon, the colony), alone or with friends, script classes on or off.
  **Severity:** medium: nobody was left standing in the wrong place in the scenes of the game files, but an honest player got two marks.

## What happened

The page says each move of a script twice: as the script's effect, which the server keeps as the character's own fact, and as "this one
stands there now", which is for the simulator. For the people of a quest the server has nothing to do with the second and drops it. But it
counted it first, five a minute. `ColonyAssassin` puts seven people in their places in one frame: the sixth and the seventh were a mark each
(`position_claim`). The minute's allowance was gone too: the next move of somebody the simulator does have to move was refused.

**The mend:** a claim the server has nothing to do with is dropped before the count. What goes to the simulator is counted as before.

## The scenes of the three game files

66 placed actors are moved by a script or a line. 63 are known to the quest tables, so their moves are the character's own; the other three
are guards of the opening, which each player has alone.

| scene | moves at one go | marks before | refused in the game |
|---|---|---|---|
| `ColonyAssassin` (Falco, two guards, four townspeople) | 7 | 2 | none: all seven are facts |
| Constans Atrius's line in Raven Rock | 5 | 0 | none |
| `ColonyTimer`, the state with the most moves | 5 | 0 | none; most are said from outside the town and are not counted |
| everything else (matchmakers, Sadri's thief, Vivec and Azura's scene, Karrod) | 1 to 3 | 0 | none |

- **The great hunt, the Hortator and the Nerevarine scenes** move nobody this way.
- **No script gets an allowance of its own.** What is still counted is a move within the cell of somebody who is in a fight, or of
  somebody no quest knows. No scene of the game files has more than three moves within one cell that could be in a fight. A loop is stopped at five
  a minute, with a mark, as before.
- **Walks** (`travel_claim`, twelve a minute): with script classes on, the walks of a player's own scripts go out as orders and are not counted. What
  is left is one or two at a time. With script classes off a walk is one leg at a time, about eight seconds each. Read and counted, not played.
- **Proof:** `server/test/scriptmoves1758.test.ts` on a real server: the seven moves alone and with a friend, script classes on and off, then a move
  of a shopkeeper; and a loop. The three scenes at the top of the table were also played on a real server with the tables of the retail files. Not run
  with an engine.
- **Needs:** server. **Ticket:** OT3-3058.
