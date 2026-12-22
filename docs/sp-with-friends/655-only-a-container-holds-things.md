# 655: A container's first contents were accepted for a door, a lever or a cup

- **Where:** `server/src/core/worldstate.ts` (`containerOpen`, `seedTimedOut`), `server/tools/scan-quests.mjs`
  (`refPositions`), `server/src/core/content-table.ts` (`refContainer`).
- **What:** the first contents of a container come from the sim peer. If it does not answer within 2.5
  seconds, the opener's own list is taken, but only for an object the game files place (OT3-322). The
  peer never answers for an object that is not a container, and doors, levers and loose items are in the
  same table. So a modified client's list became the "contents" of such an object.
- **Who is affected:** the economy. A modified client can already claim an item in its own pack, which
  is counted (`item.unexplained_increase`); things taken from a container are not, so this way was unseen.
- **Severity:** medium. Not seen live: 265 asks and no timeout in 13 days.
- **Fix:** the scan marks containers in `ref-positions.json` (`[x, y, z, 0]`; plants stay `1`), and a first
  open of a listed object without a mark is refused. With tables from before the mark nothing changes.
- **Proof:** `server/test/seednotcontainer.test.ts` (failed before the fix); `trust-loot.test.ts`.
- **Needs:** a server rebuild with new phase tables (the image build makes them). OT3-2001.
