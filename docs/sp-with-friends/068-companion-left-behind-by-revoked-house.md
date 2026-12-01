# 068: A companion carried out of a house stayed filed in the house: it did not follow its player out, and friends saw it frozen indoors

| | |
|---|---|
| Category | followers, actor authority, multiplayer visuals |
| Severity | medium: after any interior trip, a companion's copy is missing outdoors and frozen indoors for every client that did not carry it itself, its own player included after a relog |
| Who | every player with a companion who leaves an interior where nobody else stands (the common case), and every friend nearby |
| Status | fixed, unbaked (f9652ae5c: engine + peer; actors.lua is baked into both images) |
| Ticket | OT3-1063 (pass 29, queue item 2: release 7c's s1337 and s1338; these are findings 044-049 under test) |

## Where

- `server/src/core/authority.ts` `onLeave`: when the holder walks out of a cell nobody else stands in, the cell is
  revoked and goes dormant at once.
- `openmw/files/data/scripts/mp/global.lua` `MP_PlayerCellChange`: the peer's avatar teleports first, and its followers
  cross in the avatar's `onLanded` (`carryFollowers`), a frame or more later.
- `openmw/files/data/scripts/mp/actors.lua`: `MP_ActorAuthorityRevoke` dropped `held[cellKey]` and its tracked rows,
  and only `broadcastCell`'s left-cell loop reports ActorCellChange, for cells still held.

## What goes wrong (release 7c's proof run on 0a770f4b)

s1337, `harness-out/s1337-companion-share-door-relog-a1-server.log`: A walks out of the Census and Excise Warehouse.

- 17:59:55.278: avatar #3 follow-teleport to (-9888,-71563).
- 17:59:55.282: actor authority REVOKED for the warehouse.
- 17:59:55.391: carried followers step aside (Darvame Hleran lands on the street).

No ActorCellChange is sent. From then on the peer reports "Follow on peer: darvame hleran ... pos=(-9892,-71565)" on the
street, but the world still files it in the warehouse (finding 048's `visitors` row and the street's `away` row). A's
client keeps its copy indoors (since the relog its engine had carried it in on that row), and the street's poses for it
are dropped (OT3-840). The scenario fails with "darvame hleran followed A back out".

s1338, same order at 18:03:24.568, .577 and .668. The companion is outside with A, but the house still names it as a
visitor. B comes back in and finds "darvame hleran still stands at (-2,73); B's send-home lines: none": the house's
state still files it, so finding 049's `homeUnlessFiled` rightly leaves it there.

Going in works because the street stays held while A is indoors (its anchor lasts until A leaves the area), so the
street's tick sees the follower leave.

## How to reproduce

1. A recruits a companion on a street and takes it into an interior nobody else is in.
2. A walks back out.
3. The server keeps `visitors[companion]` in the interior and `awayActors[companion]` on the street. B entering the
   interior sees a frozen copy, and A's client after a relog has no companion outdoors.

## Root cause

The interior's authority ends before the companion crosses. The peer forgets the cell's rows on revoke, so its crossing
is never reported. Even if it were reported, the server would refuse it (`actor.dropped`: no longer the holder, stale
epoch).

## Fix

- Peer (`actors.lua`): on revoke, the cell's rows go to `actors.departing[cellKey]` with the epoch they were held under,
  for `DEPART_GRACE_S` (5 s, enough for a cold exterior load that defers the landing). `actors.departTick` (from
  `actors.tick`) reports an actor that turns up in another cell meanwhile as ActorCellChange for the old cell under the
  old epoch, once, and marks it away from home (048). A re-grant or the end of the grace drops the rows. Nothing else is
  said for them (no ObjectDelete for a body unloaded with the cell).
- Server: `Authority.recentlyHeld(cell, player, epoch, ms)` is true only for the cell's last holder, under the epoch it
  held, within the grace, while nobody holds the cell. `WorldState.authCheck` takes an ActorCellChange from the sim peer
  on that basis (`actor.cellchange_after_revoke`), so the usual path runs: the relay to both cells, finding 044-048's row
  moves, and the clearing of the away and visitor rows.

## Decision (2026-12-01, delegated)

Only ActorCellChange, only from the sim peer, only for 5 s, and only while the cell is dormant. Keeping interiors held
for a grace after the avatar leaves was the other option; it would change authority for every cell. Recorded in
DECISIONS-V2.

## Proof

- `server/test/departrevoke.test.ts`: the unit test checks `recentlyHeld`: the last holder and its epoch only, within the
  grace, and never after a re-grant. In the wired test, the peer takes a companion into the house, leaves (the revoke
  arrives), and then sends the house's ActorCellChange under the old epoch: it is taken, and the house names no visitor
  and the street nobody away. An unknown epoch is still dropped. Both tests fail on the old code.
- Lua runner "finding 068": a held house; revoke; the follower at count 0 for a frame, then on the street. The
  ActorCellChange names the house under epoch 11, once, and the actor is marked away from home. Past the grace nothing
  is said. This fails on the old code (nothing is sent). The runner shows 4077 passed, 0 failed. The OT3-590 tick
  excerpt test now stubs `actors.departing`.
- The tests that touch authority and actors pass: authority, actor, awayhome, actorrowhome, snapshotleft, regionhandoff,
  followerreach, phasedcrossing, enabledhome, membervarshome, netdeathhome, holderhears, peerauthority, peerfuzz,
  peeronlyauthority, inputauthority and fuzzcorpus.
- Needs the engine and peer rebake. s1337 and s1338 are the scenarios.
