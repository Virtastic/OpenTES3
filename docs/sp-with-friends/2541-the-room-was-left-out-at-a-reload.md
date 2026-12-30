# 2541: a page loaded anew inside a room: the scripts of that very room could begin from nothing

- **Where:** `server/src/server.ts` (`sendPhaseView`), `openmw/files/data/scripts/mp/objects.lua` (`viewMembersNear`), `global.lua` (`MP_RestoreDone`).
- **What the player sees:** after F5 in a room, now and then: a door that opened once is dead until the next login ([2280](2280-a-door-that-opened-once-was-dead-at-the-next-login.md)), somebody
  greets or attacks again, a chest is filled again ([1390](1390-scripts-start-from-nothing-at-login.md)).
- **Root cause, two halves:**
  1. What the scripts remember goes out with the login, but not for the room in view: its own state brings that. At a login there is no such room yet. At a resume (a page
     loaded anew within the window) there is, and its state follows `RestoreDone`, the word that lets the page's scripts go.
  2. The page sets four cells of that memory a frame, in no order. `RestoreDone` did not wait for it, so with many such cells the own room's turn could come some frames after its scripts had begun.
- **Who:** everybody, alone too. **Severity:** low by its rarity: of about 256 joins in the logs of our played runs, 11 had the order in which it can happen. Not seen in play.
- **Fix:** the room in view is sent with the login like the others. Before the scripts are let go, the page sets what it has for the cells around the player, and for
  the place the login is about to put them in: a new page still stands in the boot room at that moment. What the page itself has said and
  the server has not heard yet goes on winning (1162), and a value is set once per page (OT3-153), so the room's state changes nothing after it.
- **Proof:** `server/test/fromzero2541.test.ts` (a resume in the room and beside it; the memory comes before `RestoreDone`); Lua runner "finding 2541" (43 cells queued: those around the player at once, the others in
  their turn). Not played.
- **Needs:** engine rebake (client Lua) and peer image (server). Plane OT3-3359.
