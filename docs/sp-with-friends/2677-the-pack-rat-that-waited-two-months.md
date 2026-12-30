# 2677: a pack rat that waits was taken away after 60 days, with everything on it

- **Where:** `server/src/core/worldstate.ts` (`privateSpawnSweep`, `sweepPrivateSpawnsOnly`). Ticket OT3-3678.
- **What the original does:** a pack rat told to stay waits in the save, however long. So do the hunters a script has placed.
- **What the player notices:**
  1. the pack rat bought in Mournhold is told to stay at home and used as a chest. On the sixty-first day it is gone with everything on it. Only "Come" and "Stay" began
     the 60 days anew, not opening it, so this also happens to somebody who plays every day;
  2. a werewolf stops playing in the middle of a hunt (`BM_Ceremony2`, `BM_BearHunt2`) and comes back after two months: the living hunters are gone, the count of them is
     still in the character's record, and the stage that waits for zero never comes.
- **Who:** buyers of a pack rat; werewolves who take a long break. **Severity:** medium (goods lost, or the main quest of Bloodmoon stands still), rare.
- **Root cause:** findings 636 and 746 gave both a last day, so that what belonged to deleted characters does not stand there for ever. Nobody asked whether the character was deleted.
- **Fix:** after 60 days the server looks whether the character still exists. While there is one (for a body two friends share: one of the two), it waits. It goes only when they were deleted.
- **Not changed:** the body of a dead pack rat goes after 72 hours of the game (746). Whoever neither follows nor counts goes as before (15 minutes, or with the one it was placed for).
- **What it leaves standing:** the hunters of a werewolf who never comes back stay in the cave of that hunt, a handful for each. No player is shown them. The simulator builds them again
  while somebody is in that cave, each in its own player's world, so they fight nobody. A few idle bodies cost next to nothing; dozens would, and then a body whose player is away should not be built.
- **On the live server:** the rule of 60 days is there since 25 December; nothing can go before 23 February.
- **Proof:** a test each in `petstay746.test.ts` and `bloodmoon-huntsurvives.test.ts`, with 61 days gone; written, not run. Not played.
- **Needs:** a server rebuild only.
