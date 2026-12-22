# 901: buying from a trader's own crates counted as reaching across the map

- **Where:** `server/src/core/worldstate.ts` (`docAndRef`, the content reach check; new `tradingIn`).
- **What:** a trader sells what is in the crates and on the shelves they own, and the game files often stand those
  crates outside the walls: Arrille's are about 5,400 units from his counter. The server measured the buyer's distance
  to the crate and noted `object.content_out_of_reach`.
- **Today** the check only observes (`[limits] reachCheck`), so nothing was refused. With `enforce` every such purchase
  would be refused (past 3,000 units) and noted against the buyer.
- **Live, 300 hours:** 26 of 29 lines are trades at Arrille's, on three days.
- **How many:** 575 trader-owned containers in 72 interiors stand more than 800 units from their trader (counted in
  the three ESMs).
- **Severity:** low now, high if the check were enforced.
- **Fix:** opening or taking from a container, or taking an item off a shelf, is not reach-checked while the player
  talks to somebody in that cell or has just closed a trade there. Doors, locks, moves and deletes stay checked.
- **Cost:** somebody in a conversation can name any container in the same room. The check never saw that in 300 hours.
- **The other three lines:**
  - The tree stump in Seyda Neen, twice (2,726 and 3,513 units): Fargoth's lookout script fills it while the player
    watches from the lighthouse. Only the open is checked and the script's items arrive anyway, but under `enforce` it
    would still leave a note against an honest player. Fixed since: finding 908.
  - Galbedir's desk in the Balmora Mages Guild, once (1,266 units): Ajira's dialogue takes the fake soul gem out of it
    while the player stands downstairs talking to them. The fix covers it.
- **Proof:** `server/test/contentreach.test.ts` "finding 901" with the check on `enforce`: the crate never opened before,
  and opens and sells after; a far door is still refused. Server rebuild. OT3-2119.
