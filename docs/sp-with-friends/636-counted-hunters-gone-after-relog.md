# 636: a werewolf hunt could not be finished after a relog

- **Where:** `server/src/core/worldstate.ts` (`privateSpawnSweep`, `sweepPrivateSpawnsOnly`).
- **What:** three Bloodmoon hunts place their own enemies and count them. `hunterScript` (BM_Ceremony2,
  the Totem of Claw and Fang) and `weretrackerScript` (BM_BearHunt2) add one to `huntercount` /
  `trackercount` for each one placed, the enemy's `OnDeath` takes it back, and the stage waits for zero.
  `trackerScript` (BM_BearHunt1) waits for three deaths of the three wolves it placed.
- **Result:** what a script places is private to its owner's world and was removed when the owner logged
  out, or 15 minutes after it was placed. The counts are saved with the character. After a logout with
  two hunters alive, `huntercount` stayed 2 for good: BM_Ceremony2 50 never came, and with three alive
  no new hunter came either. In the single-player game the hunters are in the save.
- **Who:** anyone in the werewolf branch, alone or with friends. **Severity:** high (the main quest ends).
- **Fix:** a living private spawn whose death a character's quest counts by a global (the rule of finding
  632) waits for its owner: through a logout, a server restart (its placement is stored with its owner)
  and past the 15 minutes. It is dropped after 60 days. A dead one, and any other script's spawn (an
  assassin, a summoned guard), goes as before. In the retail files this is `skaal_hunter`,
  `skaal_tracker`, `skaal_tracker2`, `skaal_tracker3` and `werewolf_bearhunt`.
- **Fixed later (finding 704):** a party follower's spawns stand in the leader's world. When the leader leaves in the
  middle of the hunt, the follower no longer sees the ones their own script placed (Plane ticket, see
  `docs/quest-audit/bloodmoon.md`).
- **Proof:** `server/test/bloodmoon-huntsurvives.test.ts` (wired; seen failing: the living hunter was
  deleted). The restart was read, not tested, and was wrong: finding 705. Needs a peer rebuild (server). Not played. Plane OT3-2090.
