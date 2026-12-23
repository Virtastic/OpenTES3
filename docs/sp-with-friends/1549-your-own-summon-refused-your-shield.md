# 1549: your own summon refused your shield, and in a duel your healing

- **Where:** `openmw/files/data/scripts/mp/combat.lua` `kindRefusal` (finding 1790), on the sim peer. Found reading all Lua since
  `60271e3a8` as one piece; never live.
- **What:** 1790 keeps strangers from hiding, healing or shielding somebody everybody shares, and lets everything through on "one's own or
  the party's companion". It asked the list of followers, which holds hirelings and escorts. A summoned creature and one under
  Command Creature are in no such list, so they counted as somebody everybody shares:
  - Invisibility, Chameleon and Levitate on your own Scamp did not land;
  - in a duel your summon "fights another player", and that is your opponent: you could not heal or shield it;
  - Shield, Fortify and Resist on a creature you command did not land if it attacks on sight by nature ("an enemy of everybody").
- **Who:** whoever summons or commands and casts on the creature, alone or not. **Severity:** low.
- **Fix:** the engine is asked whose creature it is (`mp.playerSideOf`, finding 1616: avatar, summon, companion, commanded). One's own and a
  party friend's take everything. A stranger's is refused as before.
- **Proof:** Lua runner, four "finding 1549" checks (three failed before). The retail file says 50 for the Fight of every summoned creature,
  so the third case is the commanded ones' alone. Not played.
- **Needs:** server image (the sim peer runs it), with 1790. OT3-2960.
