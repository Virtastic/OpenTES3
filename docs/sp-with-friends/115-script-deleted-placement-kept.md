# 115: A script-placed effect ring's placement outlived its SetDelete

| | |
|---|---|
| Ticket | OT3-1575 (child of OT3-1063) |
| Where | server/src/core/worldstate.ts `scriptEffect` (setdelete on a net ref) |
| Who | anyone visiting a cell where a quest script once placed an effect ring, and its placer after a relog |
| Severity | low (cosmetic: a replayed visual spell; the row also counts toward the cell's placement cap) |
| Status | fixed, unbaked (server/peer image only) |

## What

Retail places four unnamed effect rings (`glenmoril_ring_bm`, `hroldar_ring`, `ulfgar_ring`,
`ritual_ring`, CLOT) with PlaceAtPC; each one's script casts a magnitude-1 visual spell, disables
itself on its first frame and SetDeletes 3 s later (pass 42). The client names a script placement
to the server (OT3-75, `objects.onItemActive` -> `requestSpawn`), which stores it in `doc.placed`.
The ring's SetDelete arrives as a `ScriptEffect setdelete` on its net id, which the server only
counted and fed to the phase capture (not phase-relevant: no-op). Nothing removed the row, so every
later cell load built the ring again from `ObjectPlace`, its script ran and replayed the visual.

## How to reproduce (before the fix)

Trigger a ring placement (e.g. the Bloodmoon Glenmoril witches' ring scene), leave, relog or have
a friend enter the cell: the ring is rebuilt and the effect plays again; `doc.placed` still holds it.

## Fix

A `setdelete` (deleted not false, not an order) on a net ref whose row is a non-actor placement
made by the reporting account (or reported by the sim peer) removes the row and its per-object
state and relays `ObjectDelete`. A friend's engine running the same ring script on someone else's
placement reports it too: ignored, so nobody can delete a friend's drop with a forged SetDelete.
Rows written before the fix are cleaned the next time their placer's engine replays the script.

## Proof

`server/test/scriptdeleteplaced.test.ts`: fails on the old code (no ObjectDelete, row kept),
passes on the new; scripteffect.test.ts and actor.test.ts still pass; tsc clean.
