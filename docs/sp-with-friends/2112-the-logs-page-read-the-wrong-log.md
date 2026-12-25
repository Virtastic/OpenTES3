# 2112: Logs and Metrics on the dashboard showed the front door only, never the world

- **Where:** `server/web/app.js` `pageLogs`, `pageMetrics`; `server/src/log.ts` `logWindow`.
- **What:** the front door and the world are two processes with a log each. Both pages asked the front door. Counted on the live server on 2026-12-23: its
  file has 13,353 lines, 0 joins, 0 lines of the simulator; the world's has 19,564 lines, 11 joins, 17,266 of the simulator. "What happened to
  me at nine?" could not be answered at the desk. The incident card named the same wrong route.
- **Beside it:** a search through all that is kept (47 MB there) was one piece of work in the world's own process, so it would have stopped everybody.
- **Who:** the operator, and whoever asks for help. **Severity:** high.
- **Fix (OT3-3194, server and page):** both pages ask the world, with the front door as a choice. The page does so for owners only (the route itself lets a moderator in, see 2130): the world's lines carry addresses; moderators
  see what they saw. Typing narrows the last 500 lines, Enter searches everything. The search takes a few milliseconds at a time, newest file first, and
  ends after 10 seconds or at its number of lines.
- **Proof:** `server/test/logsearch2112.test.ts`: 200,000 lines in six files, the oldest are found, the limit keeps the newest, and the rest of the process
  gets its turns during the search. The choice was seen in a real Chromium. Not measured on the live server.
