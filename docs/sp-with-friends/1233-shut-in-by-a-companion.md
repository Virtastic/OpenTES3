# 1233: a stranger's companion left in a doorway shut players in

- **Where:** `mwmp/bodypass.hpp`, `mwmechanics/actorutil.cpp` (`walksWithPlayer`), `mwphysics/physicssystem.cpp`, `actors.lua`,
  `worldstate.ts` (`ap.w`).
- **What:** players walk through players, but a companion or escort was solid to everybody. It stands where its leader left it, and
  nobody else can send it away. In Caius's house 6.9% of the floor spots shut somebody in when one body stands there, 4.6% at
  Arrille's, 0 to 5.3% in six Balmora halls.
- **Who:** anybody in a small room with somebody else's companion. **Severity:** medium.
- **Fix:** an NPC that is following or escorting a player stops no player. In a fight it is solid again. The sim peer tells every
  client which NPCs these are (`w`), not whom they follow, so both engines agree. Single player is unchanged.
- **Left as it is:** creatures (summons, pack animals): the client is not told what one is doing, and the two engines must
  agree. Townspeople at their places shut nobody in: with all of them at home a player reaches 87 to 96% of the floor.
- **Proof:** `doorway1232.test.ts` (0 of 300 got past before, 300 now), `worldstate.test.ts`, the Lua runner. Scenario s2118, unrun.
- **Needs:** peer and server rebuild, engine rebake, together. With an old client the sim peer lets the player through and
  their own screen does not, as before. OT3-2498.
