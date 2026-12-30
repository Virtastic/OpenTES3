# 2516: the friend who joined after the hiring found nothing of theirs on the dead companion

- **Where:** `server/src/phase/followerpack.ts` (`bury`, `stoodBy`), `server/src/phase/escort.ts` (`sawFall`).
- **What the player sees:** your friend has hired Calvus. You join the party afterwards and put something into his pack. He falls. His body lies before you with everything on it, and whatever you take goes back with "That is not here in
  the story you are in." The same when he had been told to wait and your friend was in a fight with him that was not yours.
- **Who:** a party with a companion. **Severity:** medium. Nothing was gone for good: his owner found all of it and could hand it over. As old as findings 743 and 2558.
- **Cause:** [2558](2558-a-friends-thing-on-the-dead-companion.md) and [2559](2559-killed-while-he-waited-with-all-he-carried.md) counted only who was on the walk or in the fight. Who joins later stands in the owner's world and is
  on neither.
- **Fix (OT3-3833):** whoever has laid something in, stands by his body in the owner's world and has no story of their own with him finds on it what they laid in, and nothing else. It is there once: taken by either, it goes from the
  other's. When they leave the place he is alive for them again (as in finding 1425), and what they left lies on the owner's body.
  When a passing death ends (findings 1180 and 985) the body's record goes with it, so it cannot come back at a later death.
- **Not who is on the walk with him:** when a stranger fells him and the walk goes on for the owner ([2265](2265-whose-death-it-is-on-a-walk.md)), it goes on for the guest too: he is not dead for them, no body is kept on their record, and their thing is in his pack.
- **Seen:** s2380, parts 255801 and 255901, on 26 December, before the fix.
- **Proof:** `server/test/companionquestthing.test.ts` "finding 2516" (seven cases on a real server). Not played with the fix. **Needs:** server only (peer image).
