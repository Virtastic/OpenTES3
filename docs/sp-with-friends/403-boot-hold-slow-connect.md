# 403: a slow connect let the default start loose; the boot template's death went out as the character's

- **Ticket:** OT3-1798 (child of OT3-1063). **Severity:** medium (returning characters on a slow join). **Status:** fixed, unbaked (engine rebake: client Lua).
- **Where:** `scripts/mp/bootquiet.lua` `step` (finding 400's hold), `scripts/mp/identity.lua` death step.
- **What happens:** the hold's 30 s deadline counted from the first frame at the default start (cell 0,0), not from Joined. A join slower than that (a busy gateway, a world restart's backoff) released the 0,0 actors' AI before the record arrived, and the hold never re-arms: the fight and noise of finding 400 came back behind the loading screen and could kill the boot template. That death was sent as PlayerDeath: identity.lua gates the template's bars on `baselineReady` but not its death edge. The server refused it as `state.death_unconfirmed` (a moderation anomaly against an honest player) and answered the resend with a stand-up.
- **How to reproduce:** join a character saved away from 0,0 while the gateway takes over 30 s to answer (e.g. a world restart); watch the 0,0 actors after 30 s; a death there logs `death_unconfirmed` on the server.
- **Who is affected:** returning characters on a slow join.

## Fix

The deadline (DEADLINE_S) counts from Joined; before the session the hold lasts at most
PRE_JOIN_CEILING_S (300 s, a session that never comes). The death step waits for `baselineReady`
like the bars; `wasDead` is untouched, so a body still dead after the record (a death lost across
a reconnect) sends its edge then.

## Audit of the rest of the window (no failing case)

- (a) Pickups and container takes at 0,0: the server has no `cellKey` for the player until the
  placement is announced (finding 402), so `cellsVisible` refuses them (`object.out_of_reach`); the item stays.
- (b) Levelled spawns at 0,0: rolled in the client's own engine only; the server asks snapshots
  only of a cell's holder, and an unannounced cell has none. Nothing persists.
- (c) Falling: the default start is snapped onto the terrain (`changeToExteriorCell` adjust). Traps need activation (refused, a).
- (d) Reconnect: `placePending` and `recordPending` are re-armed in the Joined call, the announce
  hold's clock and `lastCellKey` reset on leaving Joined, and the warm resume clears the placement
  (kept the live spot) or teleports and arrives; `baselineReady` resets, so bars and death wait for the record too.

## Proof

Lua runner "finding 403" (5 checks, failed first). Needs an engine rebake.
