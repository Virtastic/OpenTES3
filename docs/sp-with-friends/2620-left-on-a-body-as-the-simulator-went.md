# 2620: what lay on a creature's body was gone after a restart

- **Where:** `server/src/core/worldstate.ts` (`purgeNamedActors`, `liveDeaths`), `server/src/persist/cellstore.ts` (`actorDeaths`, `kept`).
- **Seen:** not in a run; found by reading what is stored where (OT3-3538).
- **What:** a creature of a levelled list with somebody's things on it lies there for the original's 72 hours, 2.4 hours of the clock (finding [1721](1721-what-was-put-on-a-body-went-with-it.md)). When the simulator went in that time (a crash, every deploy), the body was struck like every creature of a list, and the things on it with it. In the original both are in the save. The same shape as [903](903-pack-animal-lost-at-peer-restart.md), the pack animal.
- **How to reproduce:** kill a rat, put a sword on it, restart the server, go back.
- **Who:** whoever uses such a body as a store while the server restarts. **Severity:** low (own things lost for good, but rare).
- **Live and Christmas:** the build of 2026-12-09 (8093645c) and the Christmas branch strike the body in the same way (read).
- **Root cause:** the list rolls a new creature on the new engine, so the old row was taken for nobody's. For a body somebody has laid things on it is somebody's.
- **Fix:** such a body keeps its row, its death and its things. The next engine builds it from the row, as it builds a pack animal, and lays it down. The row says where it fell, when the server saw it fall and stopped in order; after a killed server it lies where the creature began. No list has that body any more, so after its 72 hours the server has it removed from every screen and from the simulator, and rolls nothing for it.
- **Not covered:** a body with nothing of a player's on it goes with its engine, as before, with what was not yet taken from it.
- **Beside it:** the list on the new engine rolls its next creature at once, as before. For a while there is a body and a living one.
- **Proof:** `server/test/leftonbody1721.test.ts`, the case "finding 2620". Not run, not played. Server image only.
