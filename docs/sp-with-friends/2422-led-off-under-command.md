# 2422: a hostile quest creature led off with Command Creature stayed where it was left, for everybody

- **Where:** `openmw/files/data/scripts/mp/actors.lua` (`ActorCellChange`), `server/src/core/worldstate.ts` (`noteActorAway`). **Ticket:** OT3-3345.
- **Who:** whoever's quest sends them to that creature after a stranger has led it away. **Severity:** high, rare.
- **Live:** by reading, yes: 8093645c brings nobody home who was led or drawn off.

## What

Command Creature does not touch a peaceful creature the game placed (finding 881). A hostile one it does, and the creature follows its new master over
borders and, since finding 749, through doors. When the spell ends far from home, it stays there. Finding 1472 brings home an enemy that somebody drew
over a border, but only if it was fighting or chasing when it crossed. A commanded one does neither, so it was filed as living at the new place, and the
next player found its home empty.

Counted in the game's files: 29 hostile creatures have a script of their own that writes a journal, the two goblin warchiefs, Gedna Relvel, Dagoth Gares
and the Udyrfrykte among them. (How strong a Command each of them needs was not counted.)

## Fix

The simulator says with the crossing that the creature was under a Command. The server treats it as drawn off: once nobody is near it, it is at home again
for the next who comes. While its master is with it, it stays.

## Proof

`server/test/drawnoff1472.test.ts` "finding 2422" and the Lua runner "finding 2422". Not played. No quest line asks for a creature to be brought somewhere with this spell (searched in the dialogue). A wild beast somebody commands and leaves behind to
fetch later is back at its home, as one drawn off in a fight is.

**Needs:** the server, a peer rebuild and an engine rebake (the same Lua file is in both).
