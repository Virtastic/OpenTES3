# 1898: a ring that summons for good left its creature behind at every logout

- **Where:** `global.lua` `despawnPuppet`, `Actors::removeActor` (`actors.cpp`) and `ActiveSpells::unloadActor`, on the simulator.
- **What:** a player can have a ring made with a constant Summon Golden Saint. The simulator's engine makes the creature for the player's body there. When that body
  is taken away (a logout, a new body after a refused move or a changed look), the engine ends only the effects that have a time to run. The creature of a worn thing is
  not one of them: it stayed where it was, with no master, for everybody to see. The next body puts the ring on and summons one more.
- **How to reproduce:** wear such a ring, log out beside a friend, log in again: two Golden Saints, then three.
- **Who:** whoever wears a thing with a constant summon, and everybody near. No item of the original game has one; they have to be made (a soul of 400 or more). So: rare, but it adds up
  until the simulator starts again. **Severity:** medium.
- **Fix (OT3-3054):** before the body is removed, the creatures it summoned are removed, wherever they stand. Creatures it only commands stay; those of others too.
- **Those that stand there already:** they go with the deploy itself, no clean-up is needed (read). They live only in the engine that made them; when it ends or a new one takes
  the cell, the server strikes their rows and tells every page (`authorityLeave`, `purgeNamedActors`, findings 445 and 903).
- **Left open:** a creature that stands in a cell the simulator has let go when its owner leaves is not found (it follows its owner, so this needs a lost carry through a door). It stays until the next restart.
- **Proof:** Lua runner, "finding 1898" (fails before). Not played.
- **Needs:** peer rebuild. The live build 8093645c has the fault (read).
