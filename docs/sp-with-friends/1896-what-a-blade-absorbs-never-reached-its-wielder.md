# 1896: what a blade absorbs never reached the player who swung it

- **Where:** `combat.lua` `combat.noteStrike` (new), `companion.lua`, `global.lua` `mpAvatarBlow`, on the simulator.
- **What:** the caster's half of an Absorb is read off its target on the simulator and sent to the player (finding 264). Only a spell that the page sends named
  its target. A strike enchantment lands in the engine, on every enemy that attacks on sight, and nobody was watched: the avatar got the
  Strength, the player's sheet did not.
- **Who:** whoever wields the Mace of Molag Bal, the Silver Staff of Reckoning, Clutterbane, Temreki or Her Scimitar. **Severity:** low (few weapons, but it is what they are for).
- **Fix (OT3-2995):** the body that is struck already says who struck it and whether it hit; it now says with what, and a blade or arrow with an Absorb has its target
  watched like a spell's. Nothing on the target, nothing gained, as before.
- **Proof:** Lua runner, "finding 1896" (run against the code from before: fails). Not played.
- **Needs:** peer rebuild (engine rebake for the same files). The live build 8093645c has the fault.
