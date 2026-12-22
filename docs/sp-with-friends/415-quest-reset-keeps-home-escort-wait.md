# 415: a staff quest reset left an escort waiting at home, so the NPC followed the character again

- **Where:** server `src/phase/factadmin.ts` (`/facts clear|clearcell|clearall|clearquest`, `/quest set|clear`,
  the dashboard's World facts panel), `src/phase/escort.ts` (the wait of finding 414).
- **What:** finding 414 keeps, on the character, that an escorted NPC still follows them. While the NPC
  waits in its own home cell the character has no world fact about it, and the staff tools only looked
  at facts. After "reset my quest" the NPC followed the character again the next time they came near.
- **Reproduce:** `server/test/factadmin.test.ts` "finding 415": a wait at home, then `clearquest`.
- **Who:** a player whose escort quest staff reset. **Severity:** low (staff action; not live: it needs 414).
- **Root cause:** the wait is a second record of the escort (`PlayerDoc.escortWaits`), and the reset knew only one.
- **Fix:** every clear drops the waits its scope covers, online and offline. For a quest, those whose
  follow order the tables list under one of its stages (`aifollow` / `aiescort`), unless another
  reached quest also orders it. `/quest set Q n` keeps the wait when the order is at or below `n`.
  The reply and the log name what was dropped.
- **Proof:** the test failed first; factadmin, escort, escortwait and staff-drill pass. Server rebuild.
