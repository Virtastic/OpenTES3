# 694: a stranger's kill of the Imperfect left the next player at a door that would not open

**Where:** `server/tools/scan-quests.mjs` (`analyzeScript`: `deadCounts`), `server/src/core/content-table.ts`
(`hasDeathStory`). Plane OT3-2017. Same class as finding 691.

**What a player sees.** In the Clockwork City the way to Sotha Sil goes through the Dome of the Imperfect. Another player
came through a while ago. The Imperfect lies dead, and the door says "The door does not budge. Not while the Imperfect
lives." There is nothing to kill for 72 game hours (about 2.4 real hours), and the Clockwork City has no other way out.
The same rule cost a pilgrim the Dreugh Cuirass: the shrine in Koal Cave gives it only to someone who killed the Dreugh
there, and the donation works once.

**Who is affected:** the next player through the Clockwork City, or to Koal Cave, after somebody else's kill. High.

**Cause.** Both objects answer their user by `GetDeadCount`. On a character's own engine that is their own count, so a
stranger's kill does not open the door for them, which is right. But both monsters are fought in the shared world, and
the server had no reason to call their deaths story deaths: no quest stage names them and no script changes them. So
they stayed dead for everybody.

**Fix.** The scanner now lists the deaths each script counts. When an object a player uses asks for a kill, that actor has
a story death: its killers keep it, and it stands again for everybody else after 2 game hours (4 real minutes).

**Proof.** `server/test/deathgate694.test.ts`: 3 of 3 failed before and pass after (scanner, a real server, the two retail
scripts). A full retail scan before and after: no difference but the new field. Among the actors it names, only the
Imperfect and the Dreugh had no story death already. questscan passes. Not run in a harness.

**Note.** Finding 164's sweep called this door "no defect" because the sim peer reads the world's count. That holds with
`scriptClasses` on. Live runs with it off, where the door reads the player's own count. Since finding [2625](2625-struck-before-he-woke.md) the page
runs the door with the classes on as well: a private kill never raised the world's count.
