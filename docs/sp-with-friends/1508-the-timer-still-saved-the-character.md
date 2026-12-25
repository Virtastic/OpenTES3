# 1508: a timer in a script still had the whole character written to disk every 1.5 seconds

- **Where:** `server/src/net/connection.ts` (`admitOneShot`, `scheduleAck`), `server/src/persist/playerstore.ts` (`pressed`),
  `server/src/core/quests.ts` (`timerRuns`). Findings 1033 and OT3-278 (the page's outbox) together.
- **What:** 1033 lets the value of a running timer wait 10 s for its write. But a page sends each value through its outbox. The
  event's number was written within 1.5 s as before, the whole character with it, and the acknowledgement waited for the disk
  and wrote the character itself after 3 s. 1033 was measured on the store alone, without the outbox, so in a game it saved nothing.
- **Who:** the server with many players and script classes on. **Severity:** medium with 200 players or more. Nothing was lost.
- **Fix (OT3-2867):** the number of such a value waits as the value does, and it is acknowledged before it is written. Any other
  event is acknowledged only when it is on disk, as before, and takes the waiting timer with it.
- **If the server is killed:** a running timer may be 10 s behind (as 1033 says). The page's next number is then higher than the
  server expects; it is applied, with an `outbox.gap` line in the log.
- **Proof:** `server/test/timerack1508.test.ts`, a page with an outbox on the real server: 18 looks at a running timer in 5.4 s wrote the character 3 times before
  and at most once now, and are acknowledged. A quest's stage in between is on
  disk at its acknowledgement. Server only. No game has run, and the load of many players was not measured again.
