# 745: a companion told to wait, or whose player was gone for a moment, jumped back to the door

- **Where:** `server/src/phase/escort.ts` (WHERE IT STANDS: `look`, `keepLast`, `leaving`, `end`, `start`),
  `server/src/core/worldstate.ts` (`noteEscortPoses`), `server/src/phase/variants.ts` (`seen`), `server.ts`.
- **What:** the server wrote down where an NPC on the way with a player is only when it came into another cell. So:
  1. told to "wait here" deep inside a cave, it was at the cave's entrance the next moment; outdoors, at the edge of the
     map square it had come over, up to 8192 units away. 51 speakers of the retail game have a line that stops them after they
     were asked to come along (Calvus Horatius, Tul, Rabinna, Falura Llervu, Saprius Entius ...);
  2. after a logout, a reload of the page, a dropped connection or a restart of the sim peer it started again from there,
     and had to find its way to the player, past whatever stood between them. In the cell it was hired in, it started
     from its own post;
  3. it was in full health again after a logout or a reload, however hurt it had been.
- **How to reproduce:** ask an escort to come along, go through a door, walk on for a while, and tell it to wait; or
  reload the page.
- **Who:** everybody with a companion or an escorted quest NPC, alone or in a party. **Severity:** medium.
- **Root cause:** the one place an escort knew was the last crossing (`ActorCellChange`). The sim peer streams where the
  copy stands twenty times a second, and the server passed that on unread.
- **Fix:** the server reads an escort copy's place out of that stream once a second. An escort that ends leaves the NPC
  there. The character's record of who follows them keeps the place and the health bars (every 10 s while it walks, and
  when the player leaves), and the next start, after a login or on a new sim peer, uses them.
- **Not changed:** told to wait in the very cell it was hired in, the NPC still goes back to its own post there: the sim
  peer cannot hold "moved within its own cell" for one character only.
- **Proof:** `server/test/escortpose745.test.ts`, five tests on a real server with a sim peer's stream, all five fail
  before. Not run with an engine. Server rebuild. OT3-2224.
- **In a browser:** `s1981` (two strangers hire Calvus Horatius) plays this with real clients and the real sim peer. Written, not run yet.
