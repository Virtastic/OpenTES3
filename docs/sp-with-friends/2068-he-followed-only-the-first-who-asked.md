# 2068: somebody who came along on an escort and then had the quest themselves was left with an NPC who follows nobody

- **Where:** `server/src/phase/escort.ts` (`start` of a walk that runs already, `sweep`).
- **What:** the pilgrim follows Avis. Brannoc, of the same party, stands by and has not got the quest: a guest of the walk (finding 496).
  Then he gets it: he speaks to the pilgrim too, or a stage is credited to him. His journal says he is leading him, but the server only
  answered "already walking" and kept him down as a guest, without the note that the NPC waits for him (finding 414). He got that note
  with the next cell border the pilgrim crossed. If the walk ended before one, the pilgrim stood at home for Brannoc and followed nobody.
  Most of these quests order the follow once, so his could not be finished.
- **How to reproduce:** two of a party beside the NPC; one asks him along, then the other does too. Both log out there, or the second leaves
  the party and goes, or the first does. When the second is back beside him he stands still.
- **Who:** a party that sets out together and splits up, or stops for the evening, in the cell where the walk begins. **Severity:** high for
  that one friend's quest, rare. In 17 of the 82 lines of the game that order a follow and write a stage, the follow comes first
  (counted in the scripts of the dialogue), so a friend may also be taken along a moment before the credit reaches them.
- **Fix (OT3-3387):** as soon as the server sees that a guest's own journal has come to the walk (at their own order, else within the 2 s
  pass) they are a guest no more: the NPC waits for them as for the first.
- **Goes with it:** once the friend has the quest too, the NPC's death is for good for them, as it is for the first who asked. Before, the
  guest mark brought the NPC back alive for them.
- **Not changed, only read:** a friend who finished that quest long ago and lends the walk their world has the note at once now, not only
  after a cell border, so the NPC may follow them later.
- **Proof:** `server/test/guestasked2068.test.ts` on the real server, three ways of parting (two of them fail without the fix; when the leader goes first the friend takes him over anyway). `server/test/escortmix.test.ts` found it: three
  friends and a stranger lead one pilgrim in any order (asked, led on, left behind, travel, logout, party left and joined, death, a server
  restart), and each must be able to finish alone. With the fix 120 such orders of 14 steps were run: 115 passed, and the
  other five stopped at rules of the test that asked too much (a friend's world that has no place for him, finding 747; the two minutes a
  walk goes on when all have left it). Real server, a stand-in for the simulator, no game ran.
- **Ships with:** the server (peer image).
