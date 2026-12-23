# 1817: how fast the world runs stood nowhere in the log

- **Where:** `server/src/server.ts`; the number was only on the dashboard and in `/metrics`.
- **What:** nobody could watch the world's speed from a shell on Christmas night, or look afterwards at what it was when people complained.
- **Seen:** six hours of the live server's log hold no such number.
- **Who:** the staff. **Severity:** low.
- **Fix (OT3-3063, server rebuild):** once a minute `world.minute`: players, people waiting, the slowest simulator's speed, the delay of the server's own loop.
  Numbers only, 1,440 lines a day. `deploy/ops/night-watch.sh` shows it with the free disk and the failed saves (docs/RELEASE-2026-12-25.md 5.7).
- **Proof:** `server/test/nightwatch1817.test.ts`. The script ran once against the live server, which has no such line yet: it shows "?" there.
