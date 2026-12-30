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
- **Fix (OT3-2671):** the first such event waits for the page's cell. Behind it, in order, wait the other things said again and what tells or
  changes the pack and the things around, and a death (the dead handle no items, so it must not overtake a thing put away before it). Everything
  else (chat, blows, answers) goes through at once. The page says its cell in the first
  frame after a short loss, and after a new login when it stands in its saved place (30 s by its own clock at most, longer on a machine that is frozen by
  loading), so the server waits up to two minutes. If the line dies again meanwhile nothing was taken as said, and the page says it
  once more. (The first version, cb8666d7f, held everything, for 8 s: too short for a slow start, and a chat line waited too.)
- **Proof:** `deadcell1443.test.ts` on the wire: a thing put into a chest where the line died and behind a door, on the old session and on a new login;
  the line dying again; a page that needs nine seconds to its place, whose chat line is heard meanwhile; a death after the chest, repeated before the cell is known. Three of the first four fail on the old server. The page's order (cell after Ready) was read.
  s2175 played it: passed on `65b8c54f`, 24 December, 10:44 UTC.
- **Left:** after a new login, something done in the room before the last door is still judged by the room they stand in now.
- **Exit in that moment (OT3-3560):** whoever presses Exit before the page has said its cell leaves with all of it unapplied: the shield is in the pack,
  the chest as it was, and the browser says the stages, topics, spells and script rewards again at the next login. That is on purpose, the same as a
  tab closed on the dead line. Applied at the exit, the first of them would be refused (its cell is not known) and count as said, with everything
  behind it, and the browser would forget it. Test in `deadcell1443.test.ts` (run, green, 27 December).
- **Needs:** a server rebuild.
