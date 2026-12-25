# 2536: the second player's walk order was taken for the first one's said again

- **Where:** the server, `server/src/core/scriptorders.ts` (the check for repeated orders).
- **What:** when a quest's script sends somebody out of the outdoor cell he stands in, the server puts him at the end of the walk for that character only. But the same order within ten seconds counted as
  said again whoever gave it, and that check comes first. For the second player nothing was written: he stayed where he was, and no "arrived" was said.
- **Who:** two players whose scripts give the same order within ten seconds, friends or strangers, with script classes on. Of the retail scripts five have such a walk (OT3-3506):
  - `trackerScript` (Rolf Long-Tooth, `BM_BearHunt1`, Bloodmoon's main quest) waits for its end. By reading, a stranger who stays within 500 units of him waits without end, after a new login too. Going
    more than 500 units away and coming back frees them.
  - `weretrackerStatScript`: one of the trackers stays 2,307 units from where he was sent. `hentusTravel`: looks only. `colonyAssassin` (placed there already) and `colonyAldam` (a place in a room): nothing lost.
- **Not hit:** somebody hired, freed or led ("follow the player") is ordered for each player by themselves. A walk inside one cell has a copy for each world, and the order names the copy.
- **Severity:** medium: a quest waits, no quest is lost.
- **How often:** in 13 of the 29 played runs with this walk whose server logs were kept, whatever the scenario, the second player's first order was lost (friends each time). In eleven the scripts gave it again
  about half a second later and it was taken. In two it was not: in s2242 on 583dfd775 never, and in the matrix run front-party on 98b03052f only after 251 seconds, when Rolf had gone back over the edge for one of
  them only. Strangers were never played.
- **Fix:** such a walk is counted for each character by themselves. An order for a body that both players share is still one order.
- **Same as in January:** it is the first of the three leftovers of finding [2461](2461-rolf-walks-back-over-the-edge.md) (OT3-3435, b138e6e0d), here for the live release. Where the two meet, January's side is right.
- **Left:** a friend who looks at the leader's world, and whose order comes when Rolf has already gone in it, is told that he is not there, and his place is not written for them. From his first place the
  hunt goes on for them (`friendswalk3506.test.ts`).
- **Tests:** `scriptorders.test.ts` (2536), `walkback2461.test.ts` (two strangers). **Written, not run. Not played.** Peer image (server).
