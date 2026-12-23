# 2130: the Logs page with auto-refresh started a new search every 3 seconds

- **Where:** `server/web/app.js` `pageLogs`.
- **What:** since finding 2112, Enter searches everything the world has kept, for up to 10 seconds. The search stays set, and with "auto-refresh" ticked the page asked
  again every 3 seconds without waiting: up to four searches at once, each taking its turns from the game's own process.
- **Who:** everybody in the world, while an operator looks for something. **Severity:** medium. Not on the live build 8093645c (no such search there).
- **Fix (OT3-3234, dashboard page):** the timer waits for the answer before it asks again.
- **Proof:** `server/test/logtimer2130.test.ts` (red without the mend). Found by reading 2112.
- **Corrected in 2112:** "owners only" holds for the page. The route `GET /admin/api/world/logs` lets a moderator in who calls it by hand, and has done so
  since before the live build. Whether to close it to moderators is a choice for the maintainer.
