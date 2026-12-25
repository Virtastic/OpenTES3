# 814: an escort or companion was brought along into places no door leads out of

- **Where:** the relay of `PlayerCellChange` to the sim peer (`server/src/net/connection.ts`), `entersSealedPlace` in
  `server/src/core/questplace.ts`.
- **What:** a script puts the player into Hircine's maze (Mortrag Glacier), Sotha Sil or Magas Volar. Whoever followed the
  player came along: an escort, a companion, a pack animal. No door leads out of these places. One who lost the player in
  there could not be reached again, and an escort who died in there ended their quest.
- **Cause:** the original leaves the followers where they stand when a script moves the player. The sim peer carries them
  on every far move except Recall and the Interventions (finding 025).
- **Live:** not looked for in the log.
- **Reproduce:** `server/test/sealedplace814.test.ts` without the fix: "the hunt begins: the escort stays outside" fails.
- **Who:** a player with a follower at one of these three moments. **Severity:** medium.
- **Fix:** the server marks the move into one of the three places as `alone`, the mark finding 025 made. The sim peer then
  carries nobody.
- **Kept:** doors inside these places, and the way out: a follower who is in there still comes along. A propylon still
  carries companions, which the original does not do. That cannot shut anybody in: every propylon chamber has a door.
- **Proof:** `sealedplace814.test.ts` (what the sim peer is told on each move); `roomexits.test.ts` checks that every retail
  room left only by a script is covered. That the sim peer carries nobody on `alone` is finding 025's code. Not played on
  a sim peer. Server rebuild. OT3-2348.
