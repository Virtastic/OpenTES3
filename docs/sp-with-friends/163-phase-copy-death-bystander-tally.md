# 163: a phase copy's death was every witness's, its kill only the killer's (TR_MHAttack split)

- **Where:** `server/src/core/worldstate.ts` actorDeath, the phase copy death branch (OT3-803/813/814).
- **What:** two friends NOT in a party, both at the same TR_MHAttack stage, share one phase and its 8
  fabricants (each character's `enabled` copies). Every witness in sight took a kill as a `dead`
  fact, but OT3-319's tally counted it only for the killer (and party). Splitting the "kill 4 of each"
  (GetDeadCount >= 4) left both under 4 with every fabricant dead for both: stuck for good.
- **Repro:** two unpartied friends in Plaza Brindisi Dorom during the attack; each kills half.
- **Severity:** medium (a main-quest stage can strand both; party members are unaffected).
- **Root cause:** the copy-death fact ignored the kill's owners, unlike the storied shared death
  (OT3-783/812).
- **Fix (OT3-1637):** only the kill's owners (`killeffects.deathOwners`: fighters, their party,
  every witness when no human fought) take the copy's `dead` fact; a bystander's world keeps the
  copy (the peer stands it up, OT3-803) and they kill their own. Logged `phase.copy_death_bystander`.
- **Proof:** `phasefork.test.ts` "OT3-1637 wired" (fails on the old code); phasefork + related 106/0;
  tsc clean. Server only, no rebake.
