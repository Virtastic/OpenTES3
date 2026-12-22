# 045: The street's old actor snapshot still named a follower that went indoors: the street's next grant pulled it out of the house

| | |
|---|---|
| Category | followers, actor authority, persistence |
| Severity | medium: a companion vanishes from the room its player is in and stands in the house at street coordinates (in the void or a wall); a wandering trader is put back across a border |
| Who | anyone who goes through a door with a companion while the street goes quiet behind them; anyone near an exterior NPC that wanders over a cell border |
| Status | fixed, unbaked (44e03bfb6). Peer (server TS) |
| Ticket | OT3-1063 (pass 17, queue item 1: per-cell state that stays behind when an NPC moves) |

## Where

- `openmw/files/data/scripts/mp/actors.lua` `snapshotCell`: the holder sends an `ActorSnapshot` of each held cell every
  5 s (the actors standing in it, with pose, health, AI deltas).
- `server/src/core/authority.ts` `onLeave`: when the cell empties, its **last** snapshot is folded into the cell doc
  (`actorOverrides`); the next grant of the cell (`onEnter`, `handTo`) hands that snapshot to the holder.
- `actors.lua` `MP_ActorAuthorityGrant`: each entry's actor is resolved **by ref, wherever it stands**
  (`actorOf`), and teleported to the entry's pose in its **current** cell (`cellArg = obj.cell`).

## How to reproduce (read from the code)

1. A recruits a companion on the street (cell A, exterior). The peer holds A and snapshots it every 5 s.
2. A walks through a door; the companion follows (the peer's `ActorCellChange` A to the house). The player's anchor
   leaves A at once, so A empties and goes dormant: its **last** snapshot, taken up to 5 s before the companion
   crossed, still lists the companion at its street pose. That is what is folded into A's doc.
3. Anyone makes A live again: a friend walks past outside, A walks back out, or the peer restarts (every deploy). The
   grant hands the folded snapshot to the peer, which finds the companion in the house and teleports it, inside the
   house, to the street's coordinates. Indoors, A's companion is gone from the room (or stands in the void); the
   server still files it in the house.

The same for any actor whose wander crosses an exterior border just before the cell it left goes dormant.

## Root cause

A snapshot is a list of actors keyed by ref, applied wherever the ref stands, but it was only ever refreshed by the
holder's next periodic snapshot. A crossing did not touch the snapshot of the cell the actor left, so the dormant fold
and every later grant kept an actor that was no longer there.

## Fix

The non-variant `ActorCellChange` handler drops the actor's entry from the snapshot of the cell it left: the
authority's live copy (`Authority.dropSnapshotActor`) and the copy folded into the cell doc (`actorOverrides`), both
through `withoutSnapshotActor` (authority.ts). Logged at debug as `world.snapshot_actor_left`.

## Not changed (noted, open)

- **A companion away from its home cell over a peer restart.** A fresh peer loads every content actor at its content
  placement. The snapshot of the cell the companion is in now (B) names it, but the grant resolves the ref only when
  the companion's home cell is loaded on the peer, and teleports it within the cell the engine has it in
  (`obj.cell`, its home), not within B. A dead companion's death row is in B's doc, and B's state kills the copy only
  if the home cell is loaded. So after a deploy, a companion left in a dungeon is back (alive, if it died there) at
  its home spot until its player or someone else loads both cells. Proposed: the server adds the content home cell
  (`contentRefCell`) to each grant entry that is not at home; the peer loads that cell store first (as objects.lua
  does for a relocated ref, OT3-271) and teleports into the granted cell, not `obj.cell`; the same lookup for a
  death row whose ref the peer cannot resolve. Engine (client Lua) + peer. **Done as finding 048** (ceca56834),
  which also covers a friend's client that was not there when the companion crossed.

## Proof

`server/test/snapshotleft.test.ts`: the peer holds 0,0 and snapshots a guard and the follower; 0,0 empties and is
granted again (the fold carries both); the follower crosses into Arrille's tradehouse; 0,0 empties and is granted
again: the grant names the guard only. After a restart on the same data dir, the grant from the doc names the guard
only. On the old code it fails at the second grant (both still there). actorrowhome, actor, authority, followerreach,
regionhandoff and netdeathhome pass; tsc clean.
