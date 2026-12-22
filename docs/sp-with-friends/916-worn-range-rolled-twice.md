# 916: an item enchanted with a range gave one strength on the sheet and another in the fight

- **Where:** `openmw/apps/openmw/mwmechanics/spelleffects.cpp` (the roll), `scripts/mp/identity.lua` and `global.lua` (worn
  items out and in), `server/src/core/playerstate.ts` (`PlayerEquipment`).
- **What:** an item enchanted with a constant effect of a range (Fortify Strength 1 to 25) rolls when it is put on. In the
  original game players put it on again until the roll is good. Here the player's engine rolled, and so did the body on the
  simulator that walks and fights.
- **What the player sees:** Strength +25 on the sheet after ten tries, and blows as hard as with +3. With Fortify Speed the
  simulator walks at another pace than the player. The good roll was also lost at every login; a save game keeps it.
- **How to reproduce:** enchant a ring with constant Fortify Strength 1 to 25, wear it until the sheet says +20 or more, hit
  something, log in again, read the sheet.
- **Who:** whoever makes such an item (a Golden Saint's soul or better). **Severity:** medium.
- **Fix (OT3-2455):** still one roll per wearing, made by the owner's engine only. It goes out with the worn items; the
  server leaves out what the enchantment cannot give; the simulator's body uses it, within its own record's range. The
  record keeps it: a login is not another wearing. Effects that run on (Restore Health 1 to 5) are rolled every frame on
  both sides and come out alike; they are not sent.
- **Proof:** `wornroll916.test.ts`: two equal rings with a size each, worn again, a size too large, a late joiner, a login;
  and the engine's rule on the host compiler. Lua runner for the client. Syntax gate ok. Not played.
- **Left:** a companion wearing such an item, and other players' pictures of you (a Light of a range), still roll their own.
- **Needs:** engine rebake, peer rebuild, server rebuild.
