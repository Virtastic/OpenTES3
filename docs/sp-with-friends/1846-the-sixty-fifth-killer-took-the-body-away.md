# 1846: a boss's record kept the 64 newest earlier killers, so an unfetched body could go long before its time

- **Where:** `server/src/core/worldstate.ts` (`putForkCorpse`), `server/src/persist/cellstore.ts` (`forkCorpses[].since`).
- **What:** every killer of a quest's enemy has a copy of the body of their own. A new kill kept the copies of the last 64 killers before it. With
  200 players the next ones pushed out somebody who had not fetched theirs, whatever findings 1840 and 1845 say. And each new
  kill set the time of all the older copies back to now, so the bodies of a busy boss never grew old.
- **How to reproduce:** kill Dregas Volar and leave; let 65 others kill him one after the other; come back.
- **Who:** the players of a full world. **Severity:** medium. **Live:** has the limit of 64 (read).
- **Fix:** the limit counts only copies nobody waits for any more. A copy with something on it that there is one of, or that a script keeps, is
  never pushed out, neither by the 65th killer nor by the 33rd body in one place. Each copy keeps its own time (`since`).
- **Not covered:** a single fight with more than 64 fighters: the 65th is named on no body (`deaths[].by`). A quest's thing is still handed to them.
- **Proof:** `server/test/bossbody1720.test.ts`, one case with 200 killers, fails on the code before. Server rebuild.
- **Ticket:** OT3-3100.
