# 1776: you join a friend while a fight of your own with the same opponent is still open, and their kill does not end your story with him

- **Where:** `server/src/phase/fork.ts` (`onDeath`, `corpseTakers`).
- **What:** you strike somebody beside one friend, part from that friend, who fights on, and join another friend who fights the same person. The second friend
  kills him before your eyes within about 4 seconds. The kill is counted for you and what his death says to a quest is said to you, but his body is not
  yours to search, and a moment later he stands there alive in your world.
- **How to reproduce:** see the test: two parties one after the other and one opponent, whom both friends fight.
- **Who:** whoever changes from one party to another in the middle of a fight. **Severity:** low (rare; you can kill him again, and the count is then one too high).
- **Root cause:** a friend who comes late to a fight takes the death with the others only if their own story has nothing about the opponent yet (findings 196 and
  681). A fight of their own with him that is still open was taken for such a story. It is over at the server's next passes, and with it all he left behind.
- **Fix:** an opponent who is still alive in another fight of theirs is dead for them at once, and his body is theirs to search. One who had already fallen in that
  other fight stays as he was: that kill and that body they have had. The first friend fights on.
- **Proof:** `server/test/questmpother1776.test.ts` (real server; failed before the fix: counted, and not dead). Found by `questmpmix.test.ts`, seed 910.
  Server rebuild only. Not run in a browser.
- **Ticket:** OT3-2953.
