# 2781: no blow rang on a player's armour

- **Where:** `openmw/files/data-mw/scripts/omw/combat/local.lua` (`applyArmor`), `scripts/mp/avatars.lua` (`noteArmour`), `global.lua`, `player.lua` (`MP_SelfStats`), `puppet.lua` (`MP_ArmourRang`);
  `server/src/core/playerstate.ts`, `farbars.ts`. **Ticket:** OT3-3739.
- **What the player notices:** in full plate a mace lands with the same dull thud as on bare skin; the same for a friend beside them. In the original light, medium and heavy armour each ring.
- **Who is affected:** everybody in armour, alone and with friends. **Severity:** low. By reading; the live build has it. Finding [2100](2100-no-blow-rang-on-armour.md) mended it for enemies and left this open.
- **Cause:** the blow lands on the simulator's body of the player. Its script rolls which piece was met and plays the sound there, where nobody listens; its word of it was kept for people and creatures only, so
  a player's was noted and never sent.
- **Mend:** the sound goes out with the bars that fell, to the player and to whoever stands near, the way the cry of finding [2675](2675-a-struck-player-never-cried-out.md) goes. The killing blow rings too. On by
  default, no switch.
- **Mixed versions:** an old page ignores the new word, an old server drops it.
- **Proof:** Lua runner ("finding 2781": simulator, own page, friend's page) and `server/test/avatarstats.test.ts`. Not run, not heard in a game.
- **Needs:** 2675 first (this stands on it); the engine (client Lua, also in the simulator) and the server.
