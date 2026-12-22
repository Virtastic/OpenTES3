# 1281: the Mages Guild's own readmission counted as a false claim

- **Where:** `server/src/core/quests.ts` (`faction`), `content-table.ts` (`forgivesIn`).
- **What happened:** the server believes "no longer expelled" only with a conversation or a journal entry beside it.
  Every other faction forgives in a conversation. The Mages Guild forgives by a script (finding 1280), so each honest
  readmission was an anomaly on the account. With `factionCheck = "enforce"` it was refused: a member on the screen,
  expelled on the record and again after the next login.
- **Who:** every readmitted member of the Mages Guild. **Severity:** medium (an anomaly today, the membership under enforce).
- **Fix:** in a cell where a player's own script with `PCClearExpelled` stands (the tables name the four halls), the
  reinstatement needs no conversation. A rise in rank there still does.
- **Proof:** `server/test/factioncheck.test.ts`, `finding 1281` (fails without the fix): refused in the open, no rank by
  the ring, taken back in the hall.
- **Needs:** a server rebuild. Plane OT3-2445.
