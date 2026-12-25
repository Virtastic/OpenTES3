# 2084: the note that memory is running out never came to a player whose tab had used a lot before

- **Where:** `play/index.html` (`omwMemory`). **Ticket:** OT3-3179.
- **What:** the page judges what the tab uses against a budget. Past one and a half times the budget (low 1650 MB, mid 2400, high 3300) its level is "critical":
  a log line and nothing on screen, as decided. When the browser then refuses more memory, the level is "critical" too, so nothing changed and the page
  left early: the note with its "Rejoin now" button was not shown.
- **Who:** exactly those whose memory runs out in a long session: the refusal comes at the end of a climb. The live build (8093645c) has it.
- **Severity:** high for them: places stay half loaded and nothing says why, or what to do.
- **Fix (page only):** the first refusal shows the note, whatever the level was. Once per page, as before. No new note.
- **Proof:** `server/test/clientmemory.test.ts`, failed first. Not provoked in a browser; s743 plays the refusal itself (with a level of "ok" before it).
