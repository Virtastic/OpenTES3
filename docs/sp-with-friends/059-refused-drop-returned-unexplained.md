# 059: A refused drop put back into the pack is logged as an unexplained item increase (live)

| | |
|---|---|
| Category | anti-cheat false positive (observe), new accounts, drops |
| Severity | low-medium (operations): nothing is refused twice, but every drop the server refuses (a probation account's, an item in an open trade, a full cell, a bound item) puts the player in the admin's "worst" list with an `item.unexplained_increase` for their own item |
| Who | every player whose drop is refused: above all the new accounts on probation (OT3-1102), whose every drop is refused for 24 hours |
| Status | fixed, unbaked (bbe69704f: peer, server TS) |
| Ticket | OT3-1063 (pass 25, the open lead of finding 058) |

## Where

- `openmw/files/data/scripts/mp/objects.lua` `MP_ObjectSpawnRefused`: the client placed the drop optimistically and,
  on the refusal, moves it back into the inventory (`obj:moveInto(inventory)`).
- `server/src/core/worldstate.ts` `spawn()` (and the `trade_locked` refusal in the event switch): the refusals sent
  `ObjectSpawnRefused` and credited nothing.
- `server/src/core/itemsource.ts` `observe`: the pack's count falls (the drop, declared) and rises again (the item
  back); the rise has no credit, waits PENDING_MS and is logged unexplained.

## What happened live (release 6, 2026-12-01, `docker logs opentes3-mp`)

SaintJiub (account outlander-67b21b, a new account on probation) dropped a loaf of bread at -2,-10 at 16:42:04:
`contain.drop_refused ingred_bread_01`. The avatar shed it (doc 3, had 4) at 16:42:04.38 and added it back (doc 4, had 3)
at 16:42:06.33; the client logged "drop: 1 x ingred_bread_01 appeared 1 u from us, reported as dropped". At 16:42:18
`item.unexplained_increase ingred_bread_01 delta 1`, the ring's last credits minutes old.

## How to reproduce

1. A new account (probation on, `[limits] probationHours` > 0), or any player with a refused drop (an item offered in
   an open trade; a cell at its placed-object cap; a bound weapon).
2. Drop an item. It is refused ("That cannot be dropped ...") and goes back into the pack.
3. Within about 12 s the server logs `item.unexplained_increase` for that item.

## Root cause

The server refused the drop and so knew the item stayed with the player, but itemsource only heard the client's
declarations: the fall and the rise, with nothing behind the rise.

## Fix (bbe69704f)

`worldstate.ts refuseDrop()` answers every refusal of a human's inventory drop (`contained`, `unowned`, `bound`,
`hub_copy`, `cell_full`, `reach`, `rate`, `trade_locked`) and credits the return as `returned`:

- bounded by what the record says the player holds (`heldCount`): a refusal vouches for no more than that, so a
  modified client cannot buy credits for items it never had by asking for refused drops;
- as a client-side credit: classification only, never `serverCredit()` (itemsource "THE INVARIANT"), so it widens no
  cap.

A script's placement (not `fromInventory`) and the peer's placements credit nothing, as before.

## Proof

`server/test/probation.test.ts` "finding 059": a probation account's refused dagger declared down and back up is not
unexplained; a gain past the returned count still is. It fails on the old code ("the returned dagger read
unexplained"). probation 6/0, worldstate 51/0, itemsource 28/0, cheat-bot, provenance, trade-put, trust-audit,
usedupcredit, simregionoutage, outagechargen and l10n-lint pass; tsc clean.

## Noted, not changed

`MP_ObjectSpawnRefused` moves ANY refused carriable object into the pack, a script's refused placement too (a
PlaceItem refused for `reach` or `rate`). That would be an item from nowhere; it needs a script placing a carriable
item beside a player at more than the per-minute cap, so it is noted, low, not fixed.
