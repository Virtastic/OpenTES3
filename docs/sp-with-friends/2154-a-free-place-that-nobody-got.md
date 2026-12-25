# 2154. With sixteen private copies in a cell, the place of one who had gone stayed empty

- **Where:** `server/src/core/worldstate.ts` (`syncArrivalVariants`).
- **Who is affected:** a player whose quest has moved somebody for them alone, in a cell where sixteen private copies already stand. Counted, not played: at most 14
  in Raven Rock with 256 people at one place, plus fights.
- **Severity:** low (rare; that person stands still and does not answer).
- **Ticket:** OT3-3271.

## What

When the simulator is told about a cell anew, the server stands up the copies that are needed and takes away those that are not. It did it in that order. If one
player's copy was no longer needed and another's was, in the same look, the newcomer was refused (`phase.variant_refused`, `cell_full`), and then the old
one went. Fifteen stood there and nobody looked again until something else in the cell changed.

## Fix

Who goes, goes first.

## Proof

`restroom2154.test.ts`: sixteen stand, the first leaves and a seventeenth comes in one look; without the fix fifteen are left and the seventeenth has none. relocate, crowdquests and worldstate stay green.

Server only.
