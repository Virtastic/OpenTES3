# 1487: you came late to a friend's fight and left the party, and the opponent who had fallen before you came stands there untouchable

- **Where:** `server/src/phase/fork.ts` (`dropApart`).
- **What:** a friend fights two people of a cell and one of them falls. You join the party and the fight takes you in. You leave the party while the other
  one still fights. In your own story the first one is alive, and your screen shows him. On the simulator nobody stands there for you: no blow and no
  word reaches him, until the fight is over or you walk away from it.
- **How to reproduce:** see the test: one player strikes two people and kills one, a second joins the party for a few seconds and leaves it.
- **Who:** whoever joins a party in the middle of a fight and leaves it before the end. **Severity:** medium (rare; it ends with the fight).
- **Root cause:** whoever parts from the party in the middle of a fight stays in it while their story agrees with the others' (finding 685). The fight's key
  names the fight and not its opponents, so a story in which one of them is still alive passed for the same.
- **Fix:** if one who fell in the fight is alive in the world of a member whom nobody follows, that member is out of the fight at the server's next passes
  (up to about 4 seconds), as anyone else whose story differs: both stand in their world again, the wounded one with his wounds. The others fight on.
- **Proof:** `server/test/questmpparted1487.test.ts` (real server; failed before the fix: no body on the simulator). Found by `questmpmix.test.ts`, seed 794.
  Server rebuild only. That the screen shows him is from the same test runs; not run in a browser.
- **Ticket:** OT3-2827.
