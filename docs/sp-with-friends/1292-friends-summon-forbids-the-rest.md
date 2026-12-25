# 1292: a friend's summoned bear beside you forbade the rest

- **Where:** `openmw/apps/openmw/mwmechanics/actors.cpp` (`getEnemiesNearby`, `servesAnotherPlayer`).
- **Who:** a player near a friend or stranger with a summoned bear, wolf, bonewolf or fabricant, or with any commanded or
  following creature whose Fight is high. Alone: not affected (your own follows you and is not counted).
- **What:** "You can't rest here; enemies are nearby", with nobody hostile in sight.
- **How to reproduce:** a friend casts Summon Bear; press Rest within about 2000 units of the bear.
- **Severity:** low (rest, wait and until healed are refused while it stands there).
- **Root cause:** the game counts whoever is aggressive and does not follow the player. The summons of Bloodmoon and Tribunal
  have Fight 90, and the friend's follows the friend. They never attack you (finding 525).
- **Fix (OT3-2451):** on a multiplayer client a body that serves another player is no enemy unless it fights you (a duel), or
  has turned on its own master. Single player and the simulator are unchanged.
- **Proof:** `restgate1292.test.ts` compiles the real function (failed before). Not seen in a running game. Engine rebake.
