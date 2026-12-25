# 1721: what somebody had put on a body was gone when the dead stood up again

- **Where:** `server/src/core/worldstate.ts` (`liveDeaths`; new `keepLaid`, `applyLaid`), `server/src/persist/cellstore.ts` (`leftOn`), `server/src/server.ts` (the end of a lent death: `endBody`).
- **What:** a body is where the overladen leave their things: put the spare armour on a dead bandit, carry a load to town, come back for the rest. When
  the cave brings its dead back, the body's row was deleted with everything on it, the player's own things too.
- **How to reproduce:** kill a bandit in a cave, put a sword on the body, leave. Come back when he stands again: after 72 hours of the game's time, in
  a busy cave after 12 (24 minutes). Kill him: the sword is not there.
- **Who:** everybody who uses a body as a store; sooner in the caves most people visit. **Severity:** medium (own things lost for good, rare).
- **Live:** the build of 2026-12-09 (8093645c) deletes the row in the same way (read).
- **Root cause:** a cell's reset lets through what was PUT and refills only what was TAKEN (`depositsOver`), the return of one enemy did not. In the
  original an enemy who is not flagged Respawn never goes, and neither does what lies on him.
- **Fix:** what each character had put on the body is kept for them. He carries it, and whoever kills him next, they find it on their own copy of
  his next body, with its wear and charge. An operator's reset keeps it too. A creature of a list never comes back as itself: with somebody's
  things on it, its body lies for the original's 72 hours, however busy the place is.
- **Not covered:** after those 72 hours the things on a list creature's body are gone, as in the original.
- **Proof:** `server/test/leftonbody1721.test.ts`, the first three cases (they fail on the code before it). Not played in a browser. Server rebuild only.
- **Ticket:** OT3-2830.
