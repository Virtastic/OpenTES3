# 1723: the body of a quest's enemy who had followed you into another cell was kept for you, but your page was not told of it

- **Where:** `server/src/core/worldstate.ts` (`farBodiesOf`, `notHereButThere`), `server/src/server.ts` (`diedAt`).
- **What:** the target chases you over the hill and dies there. Since finding 1720 the body stays yours for six hours after its owner has stood up again for
  the others. The server kept it, and gave what was on it to whoever asked. But the page did not show a body:
  - A page that comes back later has the actor at its home and nowhere else, and was not told where to take it from.
  - The page has one object for the actor. Its home is often the cell next door, and since finding 1468 the home says "not here", which
    switched the body off where it lay.
- **How to reproduce:** `server/test/diedaway1468.test.ts`, the first three cases (next cell, far cell, interior).
- **Who:** whoever kills a quest's enemy away from its home and does not take everything at once. **Severity:** medium (loot out of reach).
- **Live:** not there in this form: the live build (8093645c) loses the body itself (finding 1720).
- **Root cause:** findings 1143 and 1460 tell the page about bodies that a quest had moved to another cell, not about one who walked there.
- **Fix:** the place where it fell names where the actor comes from (`foreign`, as in 1143), so the page lays the body there. The home says that it
  is elsewhere (`elsewhere`, as in 1460), so the page leaves it alone.
- **Proof:** the three cases fail on the code before it. That the page then lays it down is read in `objects.lua` (`relocate`, the `disabled` list), not
  played in a browser. Server rebuild only.
- **Ticket:** OT3-2919.
