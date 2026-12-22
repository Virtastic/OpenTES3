# 772: right after a restart, an NPC you had been fighting followed you as everybody's NPC

- **Where:** `server/src/phase/fork.ts` (`returned`), `server/src/server.ts` (`onPeerJoined`).
- **What:** a restart ends every private fight. The fight stayed on the character's record until the next two-second pass. If
  the player got that NPC to follow them in between, the order for a private walk was refused and the NPC everybody shares walked off
  with them instead.
- **Who:** also a player alone, only in the first two seconds after coming back. **Severity:** low.
- **Fix:** ended fights come off the record as the player enters a cell.
- **Proof:** a case in `server/test/questmpheld771.test.ts` (real server, fails without the fix). Found by the randomized test, seed 762. Server
  rebuild only.
