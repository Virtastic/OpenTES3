# 192: drinking from the Bittercup is noted as an implausible stat raise

- **Where:** `server/src/core/playerstate.ts` (stat_raise signal); retail script `bittercup`.
- **What:** activating the Bittercup and choosing to drink raises the highest attribute by 20 and lowers the lowest
  by 20 (`Player->Mod<Attr>, 20`). The +20 is one step over STAT_IMPLAUSIBLE_STEP (15): one `stat_raise` anomaly.
  `noteGain` ignores causes; an `activate` cause is present but too general to accept on its own.
- **Who:** anyone who drinks from the Bittercup (one-time). **Severity:** low (one observe flag).
- **Status:** fixed, unbaked (OT3-1682). `tools/scan-quests.mjs statRaiseRefs` writes `stat-raise-refs.json`
  (cellKey -> refKey -> {"attributes:<id>"|"skills:<id>": N} for every placed activatable object whose script has
  `Player->Mod<Stat>, N`, N > 0); required in `build-tables.sh` and `verify-images.sh`. `core/statraises.ts`: an
  ObjectActivated of THAT ref (reach + refClaim, as blessings) explains ONE later one-step raise of a listed stat by
  at most N within 120 s (at most 4 pending per player); the bucket still pays it. Retail scan: the Bittercup is the
  only script over the 15-point signal (all eight attributes at 20). Test `server/test/bittercup192.test.ts`
  (fails before). Needs a peer (tier2) rebuild for the table; no engine rebake.
- **Harness scenario (written, unrun):** `s1600-bittercup-drink-unflagged.mjs`: in Ald Redaynia, Tower, activate:artifact_bittercup_01 + bot:msgbox:0 (drink); exactly one attribute +20; no `state.implausible_gain` stat_raise/attr_no_level names A. Needs a peer with the stat-raise-refs table. Plan test `server/test/s1600plan.test.ts` (verdicts + the cup's ref cell, script and box buttons).
