# 2171: a companion was lost by a reload after a long stay in one place

- **Where:** `server/src/core/worldstate.ts` (`authorityReleaseEverything`, `rebindFollows`, `followStale`).
- **What:** a companion waits a quarter of an hour for a leader who has gone, then others may have it (OT3-118). The quarter ran from the last border or door the leader had gone through, not from
  the moment they left. Whoever had stood in one place for longer than that and then reloaded, or lost the line for a moment, was no longer its leader when they were back: it stood still.
- **Who:** counted over the original's scripts and lines, whoever leads an animal bought from Rerlas Mon or the one Khajiit slave no quest names (`cattle_kha_f01`). Everybody else who follows a player walks as a copy of their own (`phase/escort.ts`), which has no such clock.
  **Severity:** low: telling it to follow again is enough.
- **How to reproduce:** lead one of them, stay in one cell for a quarter of an hour, reload the page.
- **Fix:** the quarter begins when the leader leaves. An animal somebody bought waits for its buyer as long as it takes (finding 270) and now also follows them again by itself after that.
- **Proof:** `server/test/companionreload2171.test.ts` (the clock shortened to three seconds); without the mend the companion does not follow. Not played.
- **Needs:** server. **Ticket:** OT3-3320. **Live (8093645c):** by reading, the same.
