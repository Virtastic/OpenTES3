# 1895: an enemy's Absorb Strength or Speed took nothing on the player's own page

- **Where:** `identity.lua` `applyPeerEffect`, `global.lua` `MP_AvatarActiveSpells`.
- **What:** the engine gives the caster of an Absorb what it takes from the target. An effect that the simulator hands to the page named the player as its
  own caster, so the page took 10 points of Strength and gave 10 back at once.
  - The avatar did lose them. The character sheet showed nothing, and the damage dealt, what the avatar can carry and its speed were lower: after an Absorb Speed
    the page walks faster than the avatar, and the player is pulled back until it ends (up to two minutes: the hands of Vemyn, Odros and Uthol).
  - After a login within that time it was the other way round: the avatar had lost nothing.
- **Who:** everybody online against ash vampires and whoever casts Absorb Attribute or Absorb Skill. **Severity:** medium.
- **Fix (OT3-2994):** such an effect is laid on the second body without a caster: taken, and given to nobody. The enemy's own gain is the simulator's, as before.
- **Kept:** the enchantment of the Mace of Molag Bal takes Strength and Magicka in one record; that one keeps the old way, as the Magicka would be lost twice.
- **Proof:** Lua runner, "finding 1895" (run against the code from before: fails). That both halves cancel is read in `spelleffects.cpp`; not played.
- **Needs:** engine rebake and peer rebuild. The live build 8093645c has the fault.
