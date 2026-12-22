# 515: in a full town an escort was refused, and the shared quest NPC walked off with the player instead

- **Where:** server `src/core/worldstate.ts` (`followClaim`), `src/phase/escort.ts` (`start`).
- **What:** a quest NPC that a dialogue tells to follow gets a copy of their own for that player. When all
  24 places for private worlds in the cell are taken, no copy can be made. Two things then went wrong:
  - the player was told "try asking again shortly", but the claim went on and took the *shared* NPC,
    who left with that player and was gone for everyone else;
  - for a second player the escort was only refused. Most dialogues give the order once, so asking again
    does nothing and the quest was stuck.
- **Reproduce:** `worldstate.test.ts` ("a second follow claim ...", first part), `escortwait.test.ts` "finding 515".
  Found by `crowdquests.test.ts`: 12 kill worlds, 9 private fights and 3 escorts in one cell, then a fourth escort.
- **Who:** any escort or follow quest where many characters with their own worlds stand in one cell.
- **Severity:** high for that quest NPC; rare below about 100 players (see 510 for the demand figures).
- **Fix:** out of places means refused, never the shared NPC. The order is kept on the character (the wait of
  finding 414) and the escort starts by itself within about 15 seconds of a place becoming free, also
  after a relog. "Wait here", an arrival or a death cancels it as before.
- **Proof:** both tests failed first and pass. Not run in a browser: between the refusal and the start the
  NPC stands still, as the text says. Needs a server rebuild. OT3-1902.
