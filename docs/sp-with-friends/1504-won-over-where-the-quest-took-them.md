# 1504: somebody a quest had moved for you alone met you as a stranger after a login

- **Where:** `server/src/core/quests.ts` (`sendPersonalDispositions`, `tellHolderOfNpc`). Findings 1533 and the private copies together.
- **What:** a quest moves some people for the one character who did it (Mehra Milo to Holamayan); everybody else still meets
  them at the old place. What such a person feels about you is kept with the cell you last talked in.
  - Won over at the old place and then moved: you go to the new place after a login, and it is not given back.
  - Won over at the new place: walk past the old place, where the others' one stands, and since 1533 the record is put
    under that cell. After the next login your own one no longer knows you.
  - In both cases the next talk is kept in place of all there had been.
- **Reproduce:** `server/test/standingcopy1504.test.ts`.
- **Who:** everybody who has done such a quest, after a login. **Severity:** medium (standing lost for good).
- **Fix (OT3-2865):** on entering a cell the server also looks for those a quest took there for this character, wherever the two
  last talked. The record moves to another cell only for an NPC this character really sees there.
- **Proof:** both cases fail without the fix and pass with it, on the real server with a real relog; a control shows that an NPC
  whom everybody shares, and who has walked, is met as in 1533. Server only. No game has run.
