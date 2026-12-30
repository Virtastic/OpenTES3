# 3847: Somebody killed one cell away stood there alive on your screen until you came near

| | |
|---|---|
| Ticket | OT3-1063 |
| Where | `openmw/files/data/scripts/mp/actors.lua` `keptDeathsTick` |
| Who | friends who spread out: one kills somebody in the cell beside the other's, where the other has not been |
| Severity | low to medium: seen from afar only, and nothing is lost; one whose body gets no more poses stands until you enter that cell |
| Status | fixed, unbaked (client Lua) |

## What

A page that is too far off for the poses of a fight is told of the death, and keeps it for the body's next pose. Finding 1493
let the body fall after three seconds without one. In s2474 on 28 December the server told of the death of an Ashlander in
14,12; the friend in 13,11 still had her at 103 health 19 seconds later.

## Root cause

The three seconds only count when the page knows who runs that cell. The server names that for the cell somebody stands in
(`authority.ts` `onEnter`), not for the cells around it. So the mend of 1493 worked only in cells the page had been in before;
its test had named the holder of the cell beside by hand.

## Fix

When nobody was named for a cell beside ours, the holder of our own counts: one simulator runs both. With no simulator there is
none for our own cell either, and nothing changes.

## Proof

- Lua runner, red before.
- s2474 (268901) on the next build. It could not be judged before, for its friend never heard of the death.
