# 2534: a stranger's Dispel freed the enemy you held with a spell

- **Where:** `openmw/files/data/scripts/mp/combat.lua` `kindRefusal` (finding 1790), on the sim peer. **Ticket:** OT3-3546.
- **What:** finding 1790 keeps whoever stands by from healing, shielding or hiding the enemy somebody else is fighting. Two ways were left:
  - Dispel, Cure Paralyzation and Cure Poison were not asked about: they ended the Paralyze, Soultrap or poison the player had put on it;
  - an enemy a quest brought in is seen by everybody at that stage of the quest, and was left out of the rule altogether: they could heal,
    shield or hide it.
- **Who:** two players without a party at the same enemy. **Severity:** low: spite only, nothing is lost.
- **How to reproduce:** paralyse a creature that fights you; a player outside your party casts Dispel on it.
- **Fix:** these three are refused as a heal is: only while the actor fights a player who is neither the caster nor in the caster's party. The same
  question, for all kinds, is asked for somebody a quest brought in. The cures of a disease always land, as 1790 decided, and so does everything
  on somebody who fights nobody: a quest's cure is cast on such a one.
- **Differs from the original on purpose,** as finding 1790 does. A stranger who means well cannot cure your enemy either.
- **Proof:** Lua runner, the "finding 2534" checks, run green on 27 December. Not played.
- **Needs:** server image (the sim peer runs it); the same file is in the engine image, where it changes nothing.
