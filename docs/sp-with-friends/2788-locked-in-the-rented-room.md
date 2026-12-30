# 2788: whoever signed out in a rented room stood behind a locked door at the next login

- **Where:** the login's way home (`openmw/files/data/scripts/mp/global.lua`), `Scene::scriptAskedCellChanged` (`openmw/apps/openmw/mwworld/scene.cpp`).
- **Who:** everybody online, alone too. **Severity:** medium. Ticket OT3-3801. Live has it, by reading; nobody has reported it.

## What the player notices

You rent a bed at one of the fifteen inns whose room has a door of its own (Balmora's four, Caldera, Pelagiad, Ebonheart, Ghostgate, Maar Gan, Sadrith Mora, three in Vivec, the
Winged Guar, Raven Rock), go in, and sign out there. When you come back the door is locked, with level 50 or 20, and you are inside. A new character has no pick that opens 50. Ways out that remain:
an Open spell, an Intervention, Recall, or `/stuck`.

## Cause

The innkeeper's script ends the night when the day is another, and locks the room the next time `CellChanged` is 1: when the guest comes in from the street. A save loaded in the room is no such arrival
in the original; there it is 0. Online a login puts the character into the boot room and then takes them home, and that is a change of cell. The calendar runs on while one is away
([748](748-days-pass-while-logged-out.md)), so the night is over at nearly every login. The simulator's side of the same question is [1413](1413-inside-is-not-coming-in.md).

The Ring of Azura is the second thing: its script hides it at every arrival, and Azura shows it once, at the end of the main quest. A page loaded anew between her words and the taking of the ring hides it
again. Whether the room's state brings it back a moment later is not known.

## Fix

For a script that locks a door, or whose object is a thing to be carried that hides itself, `CellChanged` is 0 at a login (`mwworld/loginarrival.hpp`). The rental ends when the guest has gone out and comes in again, as in the
original.

**Not chosen:** 0 for all 200 scripts that ask, as after a loaded save. Many of them put away somebody whose part is over, and here a login is the first chance to do so again for what no quest table keeps
([887](887-hidden-once-stands-again-after-relog.md)).

**Stays:** a friend who stands in the leader's rented room as the party ends, or signs in there without them, has the door locked as well, for they have not paid. `/stuck` and a Follow lead out.

## Proof

`server/test/loginarrival2788.test.ts`: the rule compiled and an innkeeper's night played (signed out, back after six days, out and in); which scripts of the game files it is for; the wiring by reading. Lua runner "finding 2788". `s472`
has a step 2b: A signs in again after the night and the room stands open. Written, not run. Not played.

- **Needs:** an engine rebake.
