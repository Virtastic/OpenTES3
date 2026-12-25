# 321: report reason and typed name carried bidi, zero-width and control characters to the staff dashboard

- **Where:** `server/src/core/social.ts` (ReportPlayer), shown on the dashboard Reports page (`server/web/app.js` pageReports) and stored in `moderation.db`.
- **What:** the reason (up to 500 characters) and the offline name typed for the target were stored as sent. Bidi overrides and isolates could reverse words or fake attribution, zero-width spaces hid words, and newlines faked a second row in the moderation trail. A reason made only of control characters counted as a reason.
- **Reproduce:** send `ReportPlayer { name: "Griefer", reason: "a‮exe.live‬\nAdmin: closed" }` and read the report in moderation.db.
- **Who:** moderators and the owner reading reports. Severity: medium.
- **XSS audit (no finding):** every dashboard interpolation goes through `html```, which escapes unless it is wrapped in `raw()`. No `raw()` wraps player text: the reports, the live map (names, `<title>`), the player tables, the logs (JSON-encoded fields), the chat log command output (`textContent`) and the confirm bodies are all escaped. Server logs are JSON lines, so a newline in player text cannot forge a log line.
- **Fix:** `sanitizeChatText` at intake for the reason and the typed name, then trim. A reason made only of controls is now `no_reason`. A static test holds the Reports page to escaped interpolation.
- **Proof:** `server/test/reportsanitize.test.ts` (fails before the fix). Server only (peer image rebuild). OT3-1756.
