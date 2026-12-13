# 409: a graceful restart rewound the world clock by up to a minute

- **Where:** server `src/core/worldtime.ts` (`WorldClock.stop`), reached from `close()` via `m7.stop()`.
- **What:** the clock free-runs every second but saves (`cells.saveShared()`) only on its 60 s
  heartbeat. `stop()` only cleared the timer, so a SIGTERM restart (every deploy) persisted the
  last heartbeat's time and lost up to 60 s of free-run: half a game hour at timescale 30. Every
  player came back to a clock and sky that had stepped backwards. Journal stamps and timed
  scripts read the earlier time again.
- **Reproduce:** `server/test/clockshutdown.test.ts`: run 61 s (one heartbeat save) and then
  40 s more, call `stop()`, and no second save happens.
- **Who:** everyone online across a deploy.
- **Severity:** low.
- **Fix:** `stop()` credits the time since the last tick and saves. `close()` then awaits the
  global write in `cellStore.close()`. It is idempotent.
- **Proof:** the test failed before the fix ("no save at stop"). After it, clockshutdown,
  worldtime and journalclock pass (48 tests). Needs a server rebuild. OT3-1807.
