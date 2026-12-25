# 2149: a disease cured at a shrine could not be caught again until the simulator restarted

- **Where:** `openmw/apps/openmw/mwmechanics/disease.hpp` (`diseaseContact`).
- **What the player notices:** you catch a disease from a blow and are cured at a shrine, by a healer's words or by a script. From then on no blow gives
  you that disease, for as long as the simulator runs. That is pleasant with Ataxia. With the blood of a vampire clan or of the werewolves it
  shuts a door: whoever was cured in the first three days, before the change, could not be bitten into one later. (Whoever WAS a vampire or a werewolf and was cured by the quest can catch the blood disease again but not change again: the game's own scripts forbid it, PCVampire and PCWerewolf are -1, and that stays.)
- **Who:** only the one who was cured. A potion, a scroll, your own spell or a friend's do not do this: they are cast on the
  body too, and the engine cleans both places. **Severity:** low, rare. Live build 8093645c: the same code (read).
- **Cause:** the engine writes a caught disease on the body and into the person's record. Every player's body on the simulator has a record of its own. The page's cure
  reaches it as the removal of a spell from the body, and the record keeps it. The next time the engine finds the disease in the record,
  takes it for known and gives the body nothing (`SpellList::add`).
- **Fix (OT3-3274):** what a player's body catches goes on the body only. Other people and creatures as before.
- **Proof:** `server/test/avatardisease.test.ts` compiles the real header against stand-ins for the engine's types; the check "finding 2149" is
  new and fails on the old code. Not played.
- **Needs:** simulator (C++), peer image.
- **Seen beside it, not changed:** for everybody else the record counts, as in OpenMW. A Cure Blight Disease on one blighted cliff racer makes all of its
  kind healthy on the simulator until it starts again, and a guard bitten by a sick rat makes the guards of the same record sick.
