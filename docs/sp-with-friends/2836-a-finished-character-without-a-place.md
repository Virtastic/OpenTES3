# 2836: a character finished while saves fail never got its place on the characters' page

- **Where:** `server/src/net/connection.ts` (`ChargenComplete`), `server/src/core/accounts.ts` `adoptCharacter`.
- **What:** a new character gets its place in the account when its creation ends, by one write. If that write failed (full disk, locked
  database) the error was swallowed without a line in the log, and nothing tried again in that session. The character's own record was
  saved later, but the characters' page did not show it: for the player it was gone.
- **Who is affected:** whoever leaves the census office while the server cannot save. A page that only loses the line and resumes says
  "finished" once more, and then the place is written if saving works by then.
- **How to reproduce:** `fullDisk()` of `server/test/fulldisk.ts`, `ChargenComplete`, make room, look at the account.
- **Severity:** high for that player, rare.
- **Fix (OT3-3766):** the owed place is kept, stands on the account meanwhile, and is written with the next write of the account or by the
  accounts' next pass (every 30 s, and at a stop). Without the second part a page loaded anew in that time would have begun the character's
  record from nothing, for an id without a place is a new game (the reader's point). Each failure is a line `accounts.slot_flush_failed`, which the word `flush_failed` on the page Logs finds.
- **Left:** the characters' page asks the gateway, which reads the disk, so it shows the character only once it is written. A world that stops before it could be written loses the place, as everything else of that time (2834).
- **Proof:** `savesfail2834.test.ts`: written, not run.
- **Ships with:** the server image. After 1 January, or earlier on the coordinator's word; the live version has the fault, by reading.
