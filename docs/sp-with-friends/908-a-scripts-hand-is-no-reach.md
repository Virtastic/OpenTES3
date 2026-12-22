# 908: a script that fills a container far from its player was counted as a reach

- **Where:** `server/src/core/worldstate.ts` (`docAndRef`), `openmw/files/data/scripts/mp/objects.lua` (`openContainerNow`).
- **What:** the live log had two reaches at the stump in Seyda Neen (-2,-9), of 2726 and 3513 units. Nobody reached for
  it. Fargoth's lookout script fills the stump while the player watches from the lighthouse, as the quest asks. The
  player's engine reports the container a script changed, and the server measured the player's distance to it. One line
  at Galbedir's desk (1266 units) is the same: a dialogue result removes the fake soul gem from it.
- **Result:** today only a log line (`reachCheck` is `observe`). Under `enforce` everything past 3000 units would have been
  refused and noted against an honest player's account.
- **Fix (OT3-2341):** the first report of such a container says it is a script's (later ones already did), and the server
  measures no hand there. That gives a cheat nothing: an open shows contents, a put costs the item, and a take marked
  as a script's is exempt only on a container some quest does move items in.
- **Proof:** `server/test/contentreach.test.ts` "finding 908" (under `enforce`) and the Lua runner "finding 908", both seen
  failing before. Server rebuild and engine rebake; an older client is still only logged.
