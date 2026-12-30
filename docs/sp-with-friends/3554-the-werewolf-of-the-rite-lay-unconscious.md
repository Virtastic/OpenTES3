# 3554: the werewolf of the Rite of the Wolf Giver lay unconscious when he should attack

- **Where:** `openmw/files/data/scripts/mp/variants.lua` (`copyState`); Bloodmoon, Altar of Thrond, `wolfgiver_f_nord`, the scripts `WolfenderInnocent` and `RitualTransform`, `BM_WolfGiver` 110.
- **What the ticket (OT3-3554) feared does not happen.** With script classes on the simulator is told once of the 250 fatigue her script takes from her in every frame. She stays down all the same: her
  record in Bloodmoon.esm has fatigue 0 (health 1, not calculated), and the engine counts a maximum of 0 as unconscious (`character.cpp`, `refreshHitRecoilAnims`). After the order maximum and current are both -250, and
  fatigue comes back only up to the maximum.
- **What is wrong instead:** at 110 `RitualTransform` has her rise, gives 250 fatigue and 250 health, makes her a werewolf and sets her on the player. In the original a Resurrect gives a new body, 0 and 250 are 250. Here she
  rises as the character's own copy (finding [630](630-script-resurrect-never-rises.md)), and a copy takes the bars of the shared one: -250 and 250 are 0, a maximum of 0 again, and the werewolf lies on the ground.
- **Who:** everybody who does the rite with script classes on, alone or with friends. **Severity:** low: he can be killed as he lies there, and 120 with the cure comes.
- **Fix:** a copy of somebody whose maximum of fatigue is below 0 (only a script does that, by taking without end) gets none, as in the files. She lies there as before, and the 250 she rises with are 250. What a copy itself
  was last seen with, after a restart of the simulator, stands.
- **Proof:** the record, both scripts and the code read; Lua runner, the checks "OT3-3554": run, green. **Not played.** s1465 plays the rite, but does not ask whether he stands.
- **Needs:** simulator scripts (peer image). **Ticket:** OT3-3554.
