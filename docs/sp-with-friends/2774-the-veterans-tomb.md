# 2774: a newcomer finds the tomb as strong as the veteran who was there first

- **Where:** `openmw/apps/openmw/mwclass/creaturelevlist.cpp`, `mwmechanics/actors.cpp` (whose level a list rolls at).
- **Who:** new characters in tombs and ruins. **Severity:** medium. Ticket OT3-3813. The live release has it. **Open. Designed below on 27 December 2026, not written:** it is not small.

## What the player notices

At level 1 you open the first tomb on the road, and things stand in it that belong to level 10 or 20.

## Cause

A list of creatures is rolled once, at the level of whoever is there when the simulator loads the place, and what it gave stands there until somebody kills it.
A level 20 who walked through and left something alive has settled it for everybody after. In the original it is always your own level at your first visit.

## How much

Counted in the three game files; the mean level of what a list gives:

| Place | for level 1 | for level 10 | for level 20 |
|---|---|---|---|
| Samarys tomb, beside Seyda Neen (5 lists) | 1.9 | 7.8 | 9.0 |
| Sharapli (3) | 6.3 | 8.0 | 9.5 |
| Arkngthand, deep ore passage (4) | 3.0 | 5.8 | 5.8 |
| Abernanit (4) | 2.0 | 4.2 | 4.2 |
| Addamasartus (1), Koal Cave (5) | 2.0 | 3.0 | 3.0 |
| Outdoors around Seyda Neen (119) | 1.7 | 3.1 | 3.3, never over 4 |
| All interiors (1,532) | 3.8 | 6.6 | 7.8 |
| All outdoors (5,946) | 3.1 | 4.2 | 4.7 |

So it matters in tombs and hardly at all outdoors. The other way round, a veteran in a newcomer's tomb finds it easy; that harms nobody.

## The rule

When the simulator loads a **room** (outdoors it hardly matters), it rolls a list again, one for one, if all of this holds:

- Nobody has been in the room for 12 minutes (six hours of the game). It is not loaded then, so nobody sees or fights anything in it.
- The room was rolled five levels or more above whoever comes in. For somebody in a party that is the **highest** level among its members who are online: a party that comes with a veteran keeps the veteran's tomb,
  also when the newcomer is first through the door. Never upwards.
- The creature is alive, at full health, in its own room, has never been struck, follows nobody and fights nobody.

What is dead stays dead and what was rolled empty stays empty, both for their old time: nothing is refilled, and nobody gets more to kill than before. A list that has nothing for so low a level leaves the old one standing.
The new roll takes the lowest level in the room, as the first one does.

What a veteran notices: a tomb left half done for more than 12 minutes can be easier afterwards, if a newcomer was in it meanwhile. What they had wounded is as it was.

## Why it is not small

1. **The simulator** (`creaturelevlist.cpp`): a list does not know at what level it was rolled, and today it rolls again only for a dead one (`mp.rerollLevelled`). It has to happen while the room is loaded, before anything in it is named or
   sent: `insertObjectRendering` is that place, and the arriving player's body is in the room by then only if they came through a door or were teleported (OT3-598). Without a body in the room it must not roll.
2. **The server** has to say how strong the party is: the simulator knows each player's level and nothing of parties. That is a field in `SimAnchors` or in the player's sheet, and it has to be there before the room loads.
3. **The names, which is the hard part.** A creature of a list has a number of the server's, and the server keeps a row for it, which the page is sent when it comes in. When a room is let go, the simulator drops its own list of them
   (`MP_ActorAuthorityRevoke`), so for a creature swapped at the next loading nobody would say that the old one is gone (`ObjectDelete` comes from that list). The page would show the old one, standing still, beside the new. So the
   simulator has to name what it swapped, the server has to take those rows away with all that hangs on the number, and the newcomer's page must not have been sent them before. That is one more answer to wait for at a door.
4. The same with a simulator that was started anew, with a room handed from one simulator to another, and with a room of which quests make several worlds.

A mistake in 3 is worse than the finding: enemies that stand still and cannot be struck, for everybody, in every tomb.

**Recommended:** not in the release of 1 January. It needs the simulator's image and a game with three browsers, and nothing of it can be proven in a test without the engine. Afterwards behind `[rules] newcomerTombs`, off until played.

**To prove it then:** a level 20 walks through the Samarys tomb, strikes one creature, kills one and leaves; after 12 minutes a level 1 comes in: the dead one lies there, the struck one is as it was, the others are of level 1, and each is
there once on the page. The same with the level 20 in the level 1's party, a step behind: nothing has changed. The same after two minutes: nothing has changed.
