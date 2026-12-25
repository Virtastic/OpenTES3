# 2072: a player's report on the dashboard showed neither what was said nor where, and could not be closed

- **Where:** `server/web/app.js` `pageReports`; `server/src/core/moderation.ts` `reportView`.
- **What:** the server sends a report's number, its state, who has it and the last lines of chat before it. The page showed the time, the two names and
  the reason. The place was not even sent. To judge "insults everybody" or to close it, the operator had to know `/reports` and `/triage`.
- **Who:** the operator, and whoever waits for help. **Severity:** medium.
- **Fix (OT3-3185, server and page):** place, state, number and the chat stand with each report; buttons find (on the Players page), take, close, reopen.
- **Proof:** `server/test/deskpages2072.test.ts`: a player really reports another, through the front door, and the report is taken, closed and reopened.
  Pressed once with a mouse in a real Chromium.
