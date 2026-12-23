# 1873: news about more than 32 players in one simulator report was thrown away

- **Where:** `server/src/core/playerstate.ts` (`handleAvatarEffectsBatch`).
- **What:** what the world does to players (a disease from a bite, a hostile Paralyze or Burden, a friend's cure, the gain of an
  Absorb) comes from the simulator in one report, with an entry for each player who has news. With more than 32 entries the
  whole report was ignored, without a line in the log. The simulator says a thing once.
- **Who:** nobody in an ordinary hour: the looks at each player are spread over the second (finding 614), so it takes more than 32
  players with news in one frame, for instance after a stall of the simulator in a big fight. The live cap goes from 30 to
  256 with the next release. **Severity:** low.
- **Cause:** the limit for one player's effects was also used for the number of players.
- **Fix (OT3-3017):** its own limit, 1024 entries.
- **Proof:** `server/test/effectsofmany1873.test.ts` (failed before). Server rebuild only. No scenario has run.
