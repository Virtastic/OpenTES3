# 1617: A player's elemental shield or Reflect killed the steward who attacked them, for everybody

- **Where:** `openmw/apps/openmw/mwmechanics/combat.cpp` (`applyElementalShields`), `activespells.cpp` (a reflected spell), `actorutil.cpp`
  (`backfireForks`), `openmw/files/data/scripts/mp/combat.lua` (`onHeldStrike`).
- **What:** a peaceful person attacks a player (a witness of a theft, somebody taunted). The player has Fire, Frost or Lightning Shield up, or
  Reflect. Whoever strikes them burns, and a mage's spell comes back. No blow of the player's was struck, so nobody asked for a private
  fight, and the harm landed on the body everybody shares.
- **What it cost:** if they died of it, they were dead for every player, as in finding 1616: up to 72 game hours for somebody no quest names.
- **Who:** every stranger who came after. **Severity:** medium (it takes several blows into the shield; the first blow back ended it).
- **How it was found:** by reading, after 1616. Not seen in a run.
- **Fix:** such harm asks for the private fight of the player and is not done to the shared body. The next blow into the shield burns the copy. It
  is no assault of the player's, as in the original. A creature's spell now says the same (1616): in the first second of a fight it could still count as
  its master's assault.
- **Left as it is:** the one blow or spell that opened the private fight costs him nothing. When the server cannot give a private fight,
  the shield does not burn such a person at all.
- **As before:** bandits, creatures, copies in a private fight, and players in a duel burn at once.
- **Proof:** the Lua runner's "finding 1617" checks; `server/test/friendlymatrix.test.ts` reads the engine half in the source only. Not played.
- **Needs:** peer rebuild (C++ and Lua); the same Lua is in the engine image. **Ticket:** OT3-2868.
