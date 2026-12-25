# 402: a returning character announced the default start (cell 0,0) before the restore teleport

- **Ticket:** OT3-1797 (child of OT3-1063). **Severity:** high (every returning character saved in an exterior; can lose their spot). **Status:** fixed, unbaked (engine rebake: client Lua).
- **Where:** `scripts/mp/player.lua` movementTick (join-time PlayerCellChange), `scripts/mp/global.lua` restoreTick / restorePositionTick, `server/src/net/connection.ts` handleCellChange.
- **What happens:** the session becomes Joined while the player still stands at the default start (finding 400), and player.lua announces that cell at once. The server takes it as the first placement (no old cell): `player.cellKey = '0,0'`, `doc.position` = the default start (debounced flush), the peer is anchored on cell 0,0 and the avatar spawned there, players in 0,0 see a ghost, owed quest spawns and personal dispositions fire for 0,0, the poses stream from there, and the restore teleport a few seconds later counts as a far exterior jump.
- **How to reproduce:** log out in any exterior other than 0,0; log in and close the tab during the loading screen (restoreTick waits up to 8 s for the record registry). The next login starts at cell 0,0. Or watch cell 0,0 from a second account while the first joins.
- **Who is affected:** every returning character whose spot is not where the engine boots them (interiors boot by name; exteriors do not).

## Root cause

The join-time announcement only waited for a non-origin position (OT3 "never announce the
origin"); it never waited for the record's placement.

## Fix

global.lua arms `mpSession.placePending` in the same call as `recordPending` (Joined with a record)
and clears it (`placeDone`) when the restore teleport arrives, the hold is released (a movement key,
a script move, an invite), the hold's deadline lapses, or the record has no spot to go to (kept the
live spot, no position). player.lua does not send its first PlayerCellChange or any pose while it is
set (`bootquiet.holdAnnounce`), bounded by 30 s. A fresh character (no record) and the sim peer are
untouched.

## Proof

Lua runner "finding 402" (8 checks: the rule, its deadline and peer exemption, the arming, the
clears, the player.lua wiring; failed first). Needs an engine rebake.
