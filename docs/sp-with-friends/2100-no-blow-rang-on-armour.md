# 2100: no blow on an enemy rang on its armour

- **Where:** `omw/combat/local.lua` (`applyArmor`, and its baked twin under `fsroot`), `actors.lua`, `puppet.lua` (`MP_Stats`), `worldstate.ts`.
- **What:** in the original a blow that meets a worn piece plays the sound of light, medium or heavy armour beside that of the wound. A page cancels its own blow on a copy, and with it went that sound: a guard in steel sounded like a naked man.
- **Who:** everybody who fights somebody in armour. **Severity:** low.
- **Fix:** the simulator rolls which piece was met, as the engine always does, and the report of the blow names its sound (`arm`, one of the engine's three). Everybody near hears that one, once. No page rolls anything.
- **Live (8093645c):** the same code, so the same fault.
- **Proof:** Lua runner, checks "finding 2100"; `actorhitpos.test.ts`. Not heard in a running game.
- **Left:** a friend's own armour stays silent on your screen when an enemy strikes them: that is another report.
- **Needs:** engine, peer image, server. **Ticket:** OT3-3190.
