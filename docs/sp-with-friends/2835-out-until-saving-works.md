# 2835: while saves fail, whoever loses the line cannot come back in

- **Where:** `server/src/core/accounts.ts` `touchCharacter`, called by every join (`server/src/net/connection.ts` `finishAuth`).
- **What:** a join writes the date of the last game into the account at once. On a full disk, or with the accounts database locked, that
  write threw in the middle of the join. By then the way back in (the resume token) was spent, and an older session of the same character
  had been sent away. The player was refused with "internal resume error" and stayed out until saving worked again. The character itself
  lost nothing: it stays in memory (2834).
  The same for the mark "creation is over" (`completeCharacter`), which a join writes for an old or self-made character that lacks it.
- **Who is affected:** everybody whose line drops, or who reloads the page, while the server cannot save. Not who stays inside.
- **How to reproduce:** `fullDisk()` of `server/test/fulldisk.ts`, close the line, resume.
- **Severity:** high while it lasts, and it lasts only while saves fail.
- **Fix (OT3-3765):** the date and the mark are written if they can be; if not, one line in the log (`accounts.last_played_flush_failed`,
  `accounts.completed_flush_failed`) and the join goes on. The next login tries the mark again.
- **Not mended by it:** who signs in fresh on the site still cannot come in on a full disk, for the front door cannot write the ticket
  the world is to read ("login ticket expired or already used", RELEASE-2026-12-25 section 5.7).
- **Proof:** `savesfail2834.test.ts`: written, not run.
- **Ships with:** the server image. After 1 January, or earlier on the coordinator's word; the live version has the fault, by reading.
