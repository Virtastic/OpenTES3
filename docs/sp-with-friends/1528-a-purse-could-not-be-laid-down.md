# 1528: five gold or more could not be laid on the ground

- **Where:** `server/src/core/worldstate.ts` (`spawn`).
- **What:** you drop fifty gold for a friend. The game says "That drop was refused: the world does not think you are carrying
  it", the gold goes back into the pack, and the server notes an `unowned_drop` against you. Up to four gold went through.
  A drop of more than 10,000 got no answer at all: the pile lay there for the dropper only.
- **Why:** the engine makes one pile of a purse laid down: `gold_005`, `gold_010`, `gold_025` or `gold_100` by its size, and
  the pile's count is the money (`mwclass/misc.cpp` `createGold`). The page named that record; every pack holds `gold_001`. So the
  server found none of it. The tests had always dropped `gold_001`, which the engine never sends for five or more.
- **Reproduce:** `server/test/provenance.test.ts` "finding 1528". In the game: drag fifty gold onto the ground.
- **Who:** everybody who hands money over that way; trade and letters work. **Severity:** medium (nothing is lost up to
  10,000, but the plain way does not work and an honest player is noted).
- **Fix (OT3-2747):** the server takes a pile for the gold it is, for the check, the pack, the ground and whoever picks it
  up. The page needs no change. Any human's gold on the ground counts as out of a pack, by any of its names (backlog 82 had
  that for `gold_001` only); no retail script lays gold down.
- **On the live server (8093645c):** yes, by its source (the refusal is on by default there).
- **Proof:** the test (7, 60 and 12,000 gold, both packs in the record afterwards, and no more than the pack holds) failed
  before. Server rebuild only. No game has run.
