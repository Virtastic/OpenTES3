# 2362: what a killer had put on the body of somebody who is dead for them for good was gone the next evening

- **Where:** `server/src/core/worldstate.ts` (`noteLaid`, `staysOn`, new; `holdsOnly`, `putForkCorpse`, `keepKillersBody`), `server/src/persist/cellstore.ts` (`laid`).
- **What:** whoever carries too much puts the spare armour on the dead and comes back for it. For an ordinary enemy that is safe since
  [1721](1721-what-was-put-on-a-body-went-with-it.md): it is on his next body. Somebody a quest needs stays dead for his killer and has no next body. His killer's own
  body of him goes after six hours of real time, and everything the killer had put there went with it ([1720](1720-the-boss-got-up-and-took-his-things.md) names it as not covered).
- **In the original** a body goes after three days of the game's time with what is on it, or never, for 149 people. But the clock stands while nobody plays: here
  one night is enough.
- **How to reproduce:** kill a quest's enemy, put a cuirass on him, come back the next evening.
- **Who:** everybody, alone or with friends, from the first quest on: 396 such people stand in the three games. **Severity:** medium (own things lost for good).
- **Fix:** the body remembers which things its killer put there. While one of them is on it, it waits, as it does for a thing there is one of
  ([1840](1840-the-body-was-gone-the-next-evening.md), 1845): after 14 days only those are left on it. Fetched, it goes at the next visit.
- **Not covered:** a death from before this build that had such things on it: they are kept on file but have no body to lie on. If the
  staff clear a character's `dead` mark, the things on that body are out of reach (before, they were lost after six hours).
- **Live:** the build of 2026-12-09 loses them sooner, with the shared death (read).
- **Proof:** `server/test/bossbody1720.test.ts`, the case of this number (red before). Not played in a browser.
- **Ships with:** a server rebuild only. **Ticket:** OT3-3336.
