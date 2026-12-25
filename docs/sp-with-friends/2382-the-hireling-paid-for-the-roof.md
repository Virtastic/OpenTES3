# 2382: the hireling on the roof paid for the fall when the roof went

- **Where:** simulator, `openmw/apps/openmw/mwmechanics/character.cpp`, `mwmp/puppets.cpp` (`forgiveFall`), `files/data/scripts/mp/global.lua` (`noteAvatarPhase`).
- **What the player sees:** as in finding 2381, but the one who dies is your hireling or companion: you stand with them on a friend's tower, the friend signs out, the tower goes, all of you drop.
- **Cause:** a player's fall is told by their own page, and the server can leave it out. Whoever walks with them falls on the simulator, where the engine takes the health itself. It spared the bodies of players only.
- **How it was found:** by reading, while mending finding 2381; the heights are measured there (up to 2154 units). No game was run.
- **Who:** guests with a companion at a stronghold or at Raven Rock. **Severity:** medium: rare, but a dead hireling is dead for good.
- **Fix (OT3-3400):** when a player's world changes, the simulator forgives the first fall of each of their followers within ten seconds. Any other fall costs what it did.
- **Not covered in the Christmas release** (from the second reading):
  - a summoned creature on the roof still pays: summons are kept in another list than those who follow;
  - so does a hireling whose guest saw the owner walk or teleport away and not sign out. The simulator keeps the walls of an owner who is still online for some 30 seconds, so the hireling stays up there after their leader
    has dropped, and falls when the ten seconds are over.
  - The mend for both (summons too, 45 seconds) is ready on the branch `ot3-fan-mp-places-january`; syntax check and Lua runner green, not run in a game.
- **Side effect:** the simulator is told of a new world also when a player walks from a place their quests have changed into one they have not. A follower's first fall in the ten seconds after that is free too.
- **Played:** s2233, red on 65b8c54f without the mend, PASS on the release head 36aaf16f6 (24 December, 16:09 UTC): the owner signs out, the hired companion on the roof falls 1,040 units and
  loses nothing. An owner who walks or teleports away, and summons, are not in it.
