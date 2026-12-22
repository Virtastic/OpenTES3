# 771: whoever you had killed stood there again when you left before the other opponent was down

- **Where:** `server/src/phase/fork.ts` (`onDeath`, `markFell`, `returned`), `server/src/phase/facts.ts` (`forked.fell`).
- **What:** in a private fight against two, the death of the first is written down when the fight ends, that is, when the second is dead or
  the fight is dropped. A player who logged out, lost the connection for more than about two seconds, or met a server restart before that
  came back to find the first one alive, with the kill counted. A quest that asks for the kill was done, one that asks
  whether they are dead was not, and what the body owed was not paid.
- **How to reproduce:** strike two townspeople, kill one, close the page, come back.
- **Who:** also a player alone. **Severity:** high: a kill is lost, and the record contradicts itself.
- **Root cause:** the waiting death was only in this process's memory. The end of the fight writes it for members whose record is loaded; one
  who had left had the fight taken off their record without it.
- **Fix:** the death is on the record at once, as a mark on the fight's own fact (it does not move the key of the player's world, so the
  other copies stay where they are). However the fight ends, that mark becomes the death. Who was not there when it fell gets no
  mark. A reload in the middle of the fight shows the body and not somebody alive.
- **Not covered:** a friend who came late and is no member of the fight, and leaves before it ends (finding 196's witness), still loses it.
- **Proof:** `server/test/questmpheld771.test.ts` (real server: logout, restart, a friend who fights on; all three fail without the
  fix). Found by the randomized test, seed 765. Server rebuild only. Not run in a browser.
