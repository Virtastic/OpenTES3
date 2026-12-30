# 2525: the friend two cells away was not told that the walk was over

- **Where:** the server: `restCrossed` in `server/src/core/worldstate.ts`. Ticket OT3-3504. Found by reading, never seen in play. It adds to finding [2461](2461-rolf-walks-back-over-the-edge.md).
- **What:** a quest has set somebody down in a cell for a character, a script sends them on, and they walk over an edge of that cell. The server moves the character's record with the walker and tells whose script
  waits. It asked who sees the walker's world in the cell he **leaves**. A friend in the leader's party who stands beside the new cell and two cells from the old one sees that world in the new cell only. Their page
  was shown that he comes in (finding 2211), and here they did not count:
  1. When the body goes on with another world (strangers near him, more of them than of the party), whoever shares the party's world hears at once that the walk is over, since their own copy stands at the end
     of the way. The friend did not hear it, and never would: their script waited on.
  2. With the leader one cell further off than the friend, the leader's record stayed at the old place, while the friend's page had the walker in the new cell. A friend without a record of their own did not
     count at all; one with the same record as the leader counted, but by their own world, so that only the friend's record moved on.
     This needs the edge to be crossed within the two seconds before the server takes away a copy that nobody is near.
- **Who:** friends in a party, script classes on. For the first also: more strangers than friends at the same step beside the same person, and a friend whose own record of the old cell is not the leader's
  (with the same record they counted already). The second has no such condition. **Severity:** low.

## Which quests

Read from the scripts and the dialogue results of the three game files, and from where everybody stands in them; not played.

- 35 scripts ask `GetAIPackageDone`. 17 of them order an `AiTravel`, 2 only an `AiEscort` (kept apart, `escort.ts`), 16 order no walk themselves: they ask it of somebody whom a line of dialogue has told to follow the player, or to walk (next point).
- Dialogue orders an `AiTravel` in four places. Only Mehra Milo's script asks for the end of it, and she walks indoors.
- Of the 17, five are outdoors:

| script | quest | over an edge, after a quest had set them down |
|---|---|---|
| `trackerScript` | `BM_BearHunt1` 45 to 50 (Bloodmoon's main quest), Rolf Long-Tooth's second walk | yes, from -21,23 back into -22,23 |
| `hentusTravel` | none: the quest is over when he goes | no: he goes out of his cell once and stays there |
| `lookoutScript` | `MS_Lookout` 20 | no, all seven ways lie in -2,-9 |
| `colonyAssassin` | `CO_12a` 30 | no, -25,19 |
| `rigmorScript` | `BM_Trial` 105 | no, -20,25 |

**So one walk of the game can meet it, and the quest does not stop for good.** The friend is then in a cell of the column -23, at least 8,192 units from Rolf. `trackerScript` halts for whoever is more than 500 units
from him, and gives the walk again when they are back within 512. The leader of the second case is further off still. No door, new talk or login is needed, and none of them would tell the script by itself. A login
beside him goes the same way, because the halt is in the record; a restart of the server gives the walk again (finding 1476).

**The live game** (8093645c) does not have `restCrossed`, and script classes are off there: nobody meets it. The build of Christmas 2026 has both, with the way out above.

## Fix

Whoever is shown that he comes in counts, by the same rule as `relayVariant`: they see somebody else's world in the new cell, and that character's world in the old cell is the walker's. The leader's record then
moves on by them too, also when the friend has the same record and counts by that. Whoever is told that the walk is over includes that leader, who hears it when they come back.

## Left

A character who is beside neither cell, and whom no friend near the walker follows, still keeps the old place. Their script gives the walk again as above.

## Proof

`server/test/walkback2461.test.ts`, three tests "finding 2525": two friends and three strangers with one Rolf, the friend two cells from the old cell; and the leader one cell beyond the friend, whose own quest has Rolf there or not.
Green with the fix. Not played. Needs the peer image (server).
