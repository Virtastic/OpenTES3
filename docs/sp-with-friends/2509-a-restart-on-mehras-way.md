# 2509: a restart while Mehra Milo was on her way lost the walk

- **Where:** `server/src/core/worldstate.ts` (the page's claim "this person walks there"), `server/src/server.ts` (`walksHerself`).
- **What the player notices:** Mehra (Vivec, the library) says "follow me" and goes to the back of the room. If the server starts again in those
  seconds, she stands at home afterwards and says "follow me" at every greeting. `A1_10_MehraMilo` 20 and the topic "Progress of Truth" do not come.
- **Who:** whoever she has asked to follow, alone or with friends, until somebody new is sent to her. **Severity:** low: the walk takes less than a minute, and her
  topic "Nerevarine cult" writes 50 without 20, so the main quest goes on.
- **Root cause:** what a restart interrupts is kept in the character's record (1476) and told to the next simulator (2001), but for a character's own copy only.
  Since [2465](2465-mehra-said-follow-me-for-ever.md) she has none: she walks herself, for everybody. Her line gives the order once.
- **Fix (OT3-3488):** her walk is kept as a copy's is. The next simulator is told once, however many friends wait for it, and nobody sends her again after she has been there.
- **Who else:** only who carries a `self-kept` script, in the three files Mehra alone. Everybody else has a copy and was covered already.
- **Left as it is:** who logged out before she arrived and comes back after a restart sends her once more, although she has been there. She walks to the back of the room, no more.
- **Proof:** `server/test/walkrestart1476.test.ts` "finding 2509" (two tests: the server, the simulator alone). Not run yet, not played.
- **Needs:** the server image. **Related:** 727, 1476, 2001, 2465.
