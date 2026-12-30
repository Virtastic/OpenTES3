# 2590: The pack animal between two rooms when the server is killed

- **Where:** `server/src/persist/cellstore.ts` (`commitWithIntent`, `flushKey`), `server/src/core/worldstate.ts` (`rehomeNet`,
  `rehomeActorRow`).
- **What:** a bought pack animal and what it carries are in the record of the room it stands in. When it walks into another room, both
  rooms change in memory, and the sweep writes them, up to 45 seconds later. But whoever picks something up, lays it down or buys it has
  that one room written at once. If the server process was killed after that and before the sweep:
  - something was taken in the room the animal had LEFT (by anybody, a stranger too): that room was on disk without it, the other one
    was not. The animal and its load were gone for good;
  - something was taken in the room it had COME TO: it was in both, in the old room with its load as it was before.
- **Without any item move too:** the server also writes a room at once when the last player in it leaves, by walking on or by closing the
  page (`onCellVacated`, `flushKey`). So an owner alone could cause it by walking:
  - they walk on out of the room the animal has just come to, or close the page there, before the sweep: that room is written with the
    animal, the one before it is not. It was in both;
  - the animal is over the border first and its owner follows: the room they leave is written without it. It was gone.

  One border with the animal behind its owner does nothing: the room is written while the animal still stands in it.
- **Who:** owners of a bought pet or pack rat. The stock and the purse of a trader of the game files who crosses a border had the same
  gap. Hired and quest companions kept their pack, which is on the character (740), but whom they follow and their script's own numbers
  are in the room's record: a companion could stand still after the restart, following nobody.
- **How to reproduce:** walk over a cell border with a loaded pack rat, let somebody drop a coin in the cell you left, kill the server
  process (not a stop) within 45 seconds. Or, with nobody else near: walk on into a third cell as soon as the rat is in the second, and
  kill it then. **Severity:** high for whom it hits, and rare: the server must be killed before the next sweep. A stop or a deploy never did it.
- **Since:** OT3-1163 and finding 044 (the rows walk with the actor). The live game (8093645c) and the Christmas build have it.
- **Mended (OT3-3531; server image; not run, unproven):** the store notes, in the same turn as the rows move, that the two rooms belong
  together. Whichever is written first takes the other with it, in one transaction, for an item move and for a room that is left
  (`flushKey`) alike; so there is no moment in the walk at which either could write one alone. Through several borders all rooms on the way go together. An item move whose write fails leaves
  all of them unwritten. In the sweep a room that cannot be written stays behind alone until the next one (45 seconds), so that it
  never keeps healthy rooms off the disk: a failed write and a kill in that time could still part the two.
- **Cost:** the walk writes nothing, however often it goes to and fro. The first item move or room left empty after it writes one more room (one for each
  further border since the last write), then none until the next walk. A creature with no pack, owner, follower's note, script numbers or
  scripted switch ties no rooms.
- **Not mended:** a load that is in two rooms already, from an earlier crash, stays so. The note where somebody away from home
  stands (048) ties no rooms by itself; it holds no item.
- **Test:** `walkingpack2590.test.ts` (both moves step by step, a pickup in each turn of the walk, a room written by `flushKey`, and a whole
  server read from disk as a killed one leaves it, also with the owner alone who walks out of the room or closes the page there).
