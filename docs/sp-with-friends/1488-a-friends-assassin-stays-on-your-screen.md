# 1488: you come into a cell, see the assassin sent for your friend, leave the party at once, and the assassin stays on your screen

- **Where:** `server/src/core/worldstate.ts` (`syncPets`, the cell state, `pushViewShift`).
- **What:** a script has sent somebody after the leader of your party (an assassin of the Dark Brotherhood, a rest ambush). You come into the cell and see
  them. You leave the party within about 2 seconds. The assassin stays on your screen until the cell is loaded again: you cannot touch them, and on the
  simulator they do not meet you.
- **How to reproduce:** see the test. In the game: walk into the cell of a leader who is being attacked, and leave the party (or the leader goes offline) at once.
- **Who:** a friend who parts from the leader right after coming in. **Severity:** low.
- **Root cause:** the server keeps a list of what it has shown each player of other people's private actors, to take it away when they part. Somebody shown by
  the picture of the whole cell came onto it only with the next 2 s pass.
- **Fix:** the picture enters them at once.
- **Proof:** `server/test/questmpgone1488.test.ts` (real server; failed before the fix). Found by `questmpmix.test.ts`, seed 828.
  Server rebuild only. Not run in a browser.
- **Ticket:** OT3-2879.
