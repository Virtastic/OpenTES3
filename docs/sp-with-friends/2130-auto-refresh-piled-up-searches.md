# 2130: the Logs page with auto-refresh started a new search every 3 seconds

- **Where:** `server/web/app.js` `pageLogs`.
- **What:** since finding 2112, Enter searches everything the world has kept, for up to 10 seconds. The search stays set, and with "auto-refresh" ticked the page asked
  again every 3 seconds without waiting: up to four searches at once, each taking its turns from the game's own process.
- **Who:** everybody in the world, while an operator looks for something. **Severity:** medium. Not on the live build 8093645c (no such search there).
- **Fix (OT3-3234, dashboard page):** the timer waits for the answer before it asks again.
- **Proof:** `server/test/logtimer2130.test.ts` (red without the mend). Found by reading 2112.
- **Owners only, by the server too (OT3-3234, decided 25 December):** the world's log is an owner's. Before, only the page kept to that. A moderator keeps the front door's log,
  now without players' addresses. `server/test/worldlog3234.test.ts`. The other pages and buttons for owners were compared with their routes: each asks for the owner itself.
  Written, not run. Server image.
