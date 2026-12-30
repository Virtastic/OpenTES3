# 059: A refused drop put back into the pack is logged as an unexplained item increase (live)

| | |
|---|---|
| Category | anti-cheat false positive (observe), new accounts, drops |
| Severity | low-medium (operations): nothing is refused twice, but every drop the server refuses (a probation account's, an item in an open trade, a full cell, a bound item) puts the player in the admin's "worst" list with an `item.unexplained_increase` for their own item |
| Who | every player whose drop is refused: above all the new accounts on probation (OT3-1102), whose every drop is refused for 24 hours |
| Status | fixed, unbaked (bbe69704f: peer, server TS); the gap (a refused script placement landed in the pack) fixed in pass 26 (see the INDEX row: engine + peer) |
| Ticket | OT3-1063 (pass 25, the open lead of finding 058) |

## Where

- `openmw/files/data/scripts/mp/objects.lua` `MP_ObjectSpawnRefused`: the client placed the drop optimistically and,
  on the refusal, moves it back into the inventory (`obj:moveInto(inventory)`).
- `server/src/core/worldstate.ts` `spawn()` (and the `trade_locked` refusal in the event switch): the refusals sent
  `ObjectSpawnRefused` and credited nothing.
- `server/src/core/itemsource.ts` `observe`: the pack's count falls (the drop, declared) and rises again (the item
  back); the rise has no credit, waits PENDING_MS and is logged unexplained.

## What happened live (release 6, 2026-12-01, `docker logs opentes3-mp`)

Player J (a new account on probation) dropped a loaf of bread at -2,-10 at 16:42:04:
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

## The gap, fixed (pass 26)

`MP_ObjectSpawnRefused` moved ANY refused carriable object into the pack, a script's refused placement too (a
PlaceItem refused for `reach`, `rate` or a full cell): an item from nowhere in the player's pack, and an unexplained
increase. On the peer, a refused placement of a missed arrow went into the dummy player's pack.

Fix (`objects.lua`): `requestSpawn` remembers which pending spawns came out of the pack (`pendingDrops`, set from
`fromInventory`). On a refusal only such a drop goes back into the pack and is said; any other refused placement is
removed (the server refused it, so it is nobody's) and nothing is said (the player dropped nothing). The ack, the
invalid-object sweep and the reconnect keep `pendingDrops` in step with `pendingSpawns`.

Proof: the Lua runner's "finding 059: only a refused DROP goes back into the pack" (a script placement refused for
`rate` is removed, not pocketed, no notice; a drop refused for `contained` still goes back and is said). It fails on
the old objects.lua (3 checks: moveInto x1, removed x0). Runner 4053 passed, 0 failed. Needs an engine rebake (client
Lua) and the peer (it runs the same objects.lua).

## Since finding 2168 (25 December 2026, unbuilt)

With [2168](2168-put-down-and-gone.md) the record keeps a refused thing by itself, so its return is no rise any more, and
the credit was left over: staff's tally of unexplained items could miss one of the same kind. The credit is given now only
for what a pack told before the drop had taken off the record already. Nothing changes for a player; the tally only
counts. `probation.test.ts` "finding 059" was red in the joined tree (its last check) and has a second case for a pack
that overtook the drop. Not run yet. Server image.
