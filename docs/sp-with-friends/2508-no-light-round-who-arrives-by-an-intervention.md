# 2508: no light around a friend who arrives by an Intervention

- **Where:** `mwmechanics/spelleffects.cpp`, `mwmp/puppets.cpp`, `player.lua`, `global.lua`, `puppet.lua`, `server/src/net/connection.ts`. OT3-2696, from [`differs-from-the-original.md`](../graphics-overhaul/differs-from-the-original.md).
- **What the player sees:** whoever casts Divine or Almsivi Intervention stands in a flash of light where they arrive, on their own screen. Everybody else at the shrine or temple sees them simply appear.
- **How to reproduce:** one player waits at a shrine, another casts the spell elsewhere.
- **Who:** whoever stands there. **Severity:** low (looks only).
- **Cause:** the light is hung on the caster's body by the caster's engine, and nothing told the others that this arrival was by an Intervention.
- **Fix:** the mover's page says it with its change of place, and the server passes it on to those who see them arrive. Their copy gets the same light, also when it is made only a moment later. Recall has no such light, a door has none, and nobody has one where they leave, as in the original.
- **Not lit:** an arrival of less than 256 units, which is announced to nobody; somebody whom a full square does not show; a copy that takes more than 5 seconds to come.
- **Proof:** `server/test/arrivallight2696.test.ts`, Lua runner "OT3-2696". Not run yet. **Not played: unproven.**
- **Needs:** an engine rebake (C++ and client Lua) and a server rebuild. An older page or an older server: as before.
