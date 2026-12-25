# 1786: an enemy's harmful magic was taken off the player's bars a second time by the page

- **Where:** `openmw/apps/openmw/mwmechanics/spelleffects.cpp` (`applyActorMagicEffect`, `adjustDynamicStat`); new rule in
  `openmw/apps/openmw/mwmp/ownbar.hpp`; `identity.lua` (`trackLocalChange`). **Ticket:** OT3-3101.
- **Who:** everybody whom an enemy touches or shoots with harmful magic, alone or with friends. The live build has it.
- **How it should be:** the simulator takes the harm off the player's body and reports the bars four times a second. The page shows them.
- **What went wrong:** the page also gets the effect itself, up to a second later, for the icon, the flash and the end. It let that copy work
  on the bars that had the harm in them already. Three things came of it:
  - **A death on the page alone.** The copy runs on for up to a second after the original is over. With 50 points a second (Daedric Bite, 49
    creatures) it takes 12 points between two reports. Whoever had less than that left fell down dead on their own screen while the
    simulator had them alive: a corpse for seconds, and a `death_unconfirmed` against the account. A Drain Health, and a friend's Fortify
    Health that ends, did it with all their points at once.
  - **Absorb Magicka was paid twice.** What magicka loses on the page counts as the player's own spending and goes to the simulator as a claim.
    Absorb Spell Points takes 5 to 20 a second for 30 seconds, and took it once more. Damage Magicka had been left out for this reason;
    Absorb Magicka had been forgotten. 10 people and creatures cast it, and the Mace of Molag Bal has it.
  - **The bar jumped:** too low, then up again with the next report.
- **How many:** counted in the retail files: 201 people and creatures have a harmful spell of 20 points a second or more, 63 a Drain Health, 65 an
  Absorb Health.
- **Fix:** while the simulator rules the body, an effect that came from it no longer moves health, magicka or fatigue by Damage or Absorb: the bars
  have it. And magic never takes the last point of health on the page, nor knocks the player out there: both are the simulator's word. In an
  outage the page pays itself, as before.
- **Stays:** a trap's or a potion's harm still ticks on the page at once, half a second before the simulator's; the bars settle it.
- **Proof:** `server/test/ownbar1786.test.ts` (the rule, compiled and run; the effects go by it) and the Lua runner (the last point left standing is
  not claimed as a heal); both failed before. The syntax gate with gcc and clang. Read and counted, not seen in a game.
- **Needs:** engine rebake. The simulator's own rules do not change.
