# 698: a friend who came in late made Almalexia whole again in the middle of the fight

**Where:** `server/src/core/scriptorders.ts`, `server/src/server.ts` (`orderStoryConflict`), `server/tools/scan-quests.mjs`
(`journalRead`). Plane OT3-2092.

**What a player sees.** One player is fighting Almalexia. A friend who has not heard her speech yet walks in. Over the
next minute and a half her health jumps back to full, up to five times.

**Who is affected:** parties whose members reach her at different moments, once `[sharing] scriptClasses` is on. It is
off on the live server, where the server takes no such order from any client (finding 184). Medium.

**Cause.** Until TR_SothaSil 70 her script keeps her at `SetHealth 3000`, five times in the speech. Each engine runs
its own copy and the server passes the line on to the one actor. For Dagoth Ur the same thing was stopped (OT3-902) by
comparing the story globals his script reads. Almalexia's script asks for a quest stage, which was not compared.

**Fix.** While someone fights an actor, a health, magicka or fatigue that a script sets on it is taken only from the
fighters themselves, or from a character at the fighter's stage of the quests that script asks about. The scanner now
lists those quests for each script. With nobody fighting, nothing changes.

**Proof.** `server/test/bossheal698.test.ts`: all three cases failed before and pass after, one of them on the retail
script. scriptorders tests 31 of 31. Not played in a harness. Needs a peer rebuild (server and tables).

**Still open.** The late friend still hears the speech with their controls off beside the fight (finding 696).
