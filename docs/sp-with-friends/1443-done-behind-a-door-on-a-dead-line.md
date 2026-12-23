# 1443: what you did behind a door on a dead line was judged by the room you had left

- **Where:** `server/src/net/connection.ts` (`holdForCell`).
- **What the player notices:** the connection stalls, they go into a house and put a shield into a chest. The connection comes back. The shield is in
  no chest and gone from the pack. The same for things taken, for what a talk there did, and for a script's variables. After more
  than five minutes (a new login) also in the room where they had been all the time.
- **Who:** whoever crosses a door or a cell's edge in the up to 12 s of a dead line, or is away for longer than five minutes with something unsaid.
  **Severity:** high for whoever it hits, rare.
- **Root cause:** what was not confirmed is said again right behind the login. Which cell the page stands in is said a frame or more later. In
  between the server has the cell of the last session, or none, and everything about another cell is "out of reach". A refused
  event counts as said, so it does not come again. Before finding 1441 the player was put back into the old cell, so
  this only became possible to notice with it.
- **Fix (OT3-2671):** the first such event waits for the page's cell, and everything the page says after it waits behind it, in order; 8 s at most.
  If the line dies again meanwhile nothing was taken as said, and the page says it once more.
- **Proof:** `deadcell1443.test.ts` on the wire: a thing put into a chest where the line died and behind a door, on the old session and on a new login;
  the line dying again. Three of the first four fail on the old server. The page's order (cell after Ready) was read. Not played;
  s2175 (unrun) goes there.
- **Left:** after a new login, something done in the room before the last door is still judged by the room they stand in now.
- **Needs:** a server rebuild.
