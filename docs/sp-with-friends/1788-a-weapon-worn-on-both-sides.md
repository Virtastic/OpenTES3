# 1788: a weapon near its end was put away some strokes early

- **Where:** `openmw/apps/openmw/mwmechanics/combat.cpp` (`reduceWeaponCondition`). **Ticket:** OT3-3103.
- **Who:** everybody who fights with a weapon that wears (bows too), alone or with friends. The live build has it.
- **How it should be:** the player's body on the simulator strikes the blow and wears the weapon. Its figure reaches the page about every two seconds.
- **What went wrong:** the page strikes the same blow at its copy of the enemy, for the picture, and wore its own weapon as well, by its own dice. The
  server ignores the page's figure while the simulator reports, so the two did not add up over a fight. In between, the page was up to two seconds of
  strokes ahead: a weapon near its end reached 0 there first and was put away, and so it left the hand of the body that fights too.
- **Severity:** low. Nothing is lost for good: the weapon had some points left and could be taken in hand again.
- **Fix:** while the simulator rules the body, the page wears no weapon. What breaks on the simulator comes off on the page since finding 1532.
- **Proof:** `server/test/ownbar1786.test.ts` (its last check failed before) and the syntax gate. Read, not seen in a game.
- **Needs:** engine rebake.
