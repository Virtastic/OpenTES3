# 2127: rolled back and released again, a werewolf's hunt waits for hunters the old build took away

- **Where:** the live build `8093645c` (`core/worldstate.ts`, `sweepPrivateSpawnsOnly`); here `server/tools/after-rollback.mjs`, `server/src/core/stuckrepair.ts`.
- **What:** the first login on the release counts the hunters of BM_Ceremony2 and BM_BearHunt2 anew ([2125](2125-hunters-that-were-taken-away-are-waited-for.md)), once for each
  character (`huntsSeen`). From then on the release keeps the hunters, so the count is right. If the images go back that night, the old build takes them away again: at the sign-out of
  their character, or as soon as anybody enters the place while that character is away. The count and `huntsSeen` stay. With the release back, nothing is counted anew, and the hunt waits for good.
  The Ristaag (BM_BearHunt1 at 60 with its three werewolves placed) is the same: they are gone, and their three deaths are waited for.
- **How to reproduce:** release: hunt until a hunter is placed, sign out. Old images on the same data: sign in and out, or let somebody else enter the tombs. Release again.
- **Who:** a werewolf in one of the three hunts at the moment of a rollback. **Severity:** high for them (main quest), and only after a rollback.
- **Fix (OT3-3288):** `after-rollback.mjs`, which that night runs anyway once the release is back ([1921](1921-what-a-rollback-does-to-strong-potions.md)): whoever is in one of the hunts is
  counted anew at their next login, as in 2125: who still stands of theirs, and who the place has of its own. The hunters' dead stay counted. In the dry run: `hunt` with the character.
- **If the tool is not run:** `/quest set <player> BM_Ceremony2 50`, `BM_BearHunt2 30`, or `BM_BearHunt1 70`, with the player's own account of it.
- **Proof:** seen with the old build's own code on a folder of the release: one hunter counted, none there, not repaired at the next login, both ways of losing them. `server/test/oldhunts2125.test.ts` "2127":
  the tool on such a folder, then the login. Not played.
- **Needs:** server image (the tool is in it). In the live build 8093645c: the cause, yes.
