# 752: a friend who had just left was shown online

- **Where:** `server/src/core/social.ts` (`presentRows`).
- **What:** log in within a second of a friend or party member leaving, and your Friends list and your party said they
  were online, with the cell they had stood in. It put itself right at the next beat, up to 10 seconds later. After a
  crash of the server everybody it had thrown out was shown online for up to 30 seconds.
- **Reproduce:** two friends in one party. One leaves; the other logs in within the same second.
- **Who:** friends who leave and come at the same moment, and everybody right after a crash. **Severity:** low.
- **Cause:** who is online anywhere is read from a table all worlds share, at most once a second. The row of the friend
  who left was cleared at once, but the login read the copy made while they were still there. This world knows better
  who stands in it.
- **Fix:** a row that names this world counts only while this world's own list has that player. Rows of other worlds
  are as before.
- **Proof:** `friendleft752.test.ts` failed before.
- **How it was found:** the rehearsal of the Christmas upgrade (`upgraderehearsal.test.ts`, "everybody is told exactly
  what the live build tells them") failed once: "actual false, expected true" for a friend. A probe ran both builds with a
  fast and a slow login: both said "online" when the login was fast and "away" when it took 0.7 seconds or more. The test
  compared two equal mistakes, and that day the machine was slow in one of the two runs only. **Nothing is wrong with
  the upgraded data.** Now the release must say the truth, fast and with a login that takes 1.1 seconds; the live
  build's old mistake is forgiven only in that one field and only where the release says "away"; and the test waits
  until a player has left instead of for 150 ms. With the fix taken out it fails.
- **Two more things in that test hung on the pace of the machine**, found while it was repeated under load. What the server
  sends every two seconds (the party frame) fell into a visit or did not: every visit now lasts a whole pass. With that,
  the first pass after a start showed: it takes the mark of a walk that is over off an NPC, on both builds; the live build
  then sends the NPC to where it stands already, the release does not (finding 760, on purpose). The test forgives that
  order only when the record the player logged in with names the very same place.
- Server rebuild. OT3-2493.
