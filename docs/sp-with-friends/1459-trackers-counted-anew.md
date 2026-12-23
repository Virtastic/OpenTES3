# 1459: a login during the hunt for the Skaal trackers, and it never ended

- **Where:** `BM_BearHunt2`, the werewolf's side of Bloodmoon (`weretrackerScript` on a marker in the cell -22,23); `server/src/core/content-table.ts`,
  `server/src/core/stuckrepair.ts`. With script classes off, as live today.
- **What the player notices:** you kill all the trackers, no more come, and the journal does not move from 10 to 30. The main quest stops there for a werewolf.
- **Reproduce:** kill one or two trackers, sign in again before the next one arrives (25 seconds), finish the hunt.
- **Who:** anybody who signs in again in the hunt while fewer than three trackers stand. **Severity:** high.
- **Root cause:** the script sets `trackercount` to 3 once, at the start, and remembers that in `doOnce`. With classes off nobody filed it, so each login set
  the count to 3 again. The count is the character's and is kept. The stage waits for ten dead and a count of zero, and one or two too many never go.
- **Fix (OT3-2746):** the script is always named for filing. Who is in the middle of the hunt at the update is not counted once more: only this script
  gives the count its first value, so a stored count of 0 or more says that it ran.
- **Not repaired:** a count that is wrong already. How many trackers stand is not in the record. Staff: `/quest set <player> BM_BearHunt2 30`
  (docs/PLAYTEST-OPS.md, the row of 636 and 637). A record of the live build does prove it: [2125](2125-hunters-that-were-taken-away-are-waited-for.md).
- **Looked at beside it:** `hunterScript` (`BM_Ceremony2`) counts from what is stored and has no such first time.
- **Proof:** `server/test/hunthall1458.test.ts` plays the script; `fromzero1390.test.ts` on the retail files, failed before. Read and tested, not played.
- **Needs:** server rebuild. In the live build 8093645c: yes.
