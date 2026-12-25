# 860. Who had struck an NPC was forgotten when the simulator died or handed it over

- **Where:** `openmw/files/data/scripts/mp/actors.lua` (`hitBy`), `server/src/core/worldstate.ts` (deaths),
  `server/src/core/quests.ts` (`PeerKnockout`).
- **Who is affected:** two friends who are not in one party and fight the same NPC while the simulator
  crashes or is restarted (one simulator, live today); and, once several simulators run, whoever fights an NPC
  that walks over the border between two of them.
- **Severity:** medium.
- **Ticket:** OT3-2098.

## What the player sees

Both strike a quest target. The world stands still for some seconds and goes on. One of them lands the last
blows. The other, who did half of the work, gets no kill count and no quest step, although both would have had
them without the interruption.

## Cause

Melee, arrows, summons and followers are resolved in the sim peer. It keeps who struck what for 30 s and names
them with the death. That list was nowhere else: it died with the process, and a second peer taking the NPC over
started with an empty one.

## Fix

The peer reports each fighter's blows as they land (`ActorHitBy`: the first at once, then every 5 s per player
and actor). The server keeps them (`server/src/core/blows.ts`) and joins its list to the one a death or a
knockout names. It is kept by character, so a player who reloaded the page meanwhile still counts, and per
private copy. While nobody simulates the cell the 30 s do not run (at most 5 minutes). A death or a revival
empties it. Only the cell's own simulator is believed.

## Proof

- `server/test/peerblows.test.ts`: a peer dies after two players struck; a new one reports the death naming only
  the second. Before: the first gets no kill count. A bystander still gets none.
- `server/test/peercluster.test.ts`: struck on one side of a border, killed on the other: both are credited.
- Lua runner: blows on an actor without a script are reported, once at first, again after 5 s, and at once after
  it died and stood up.

Needs: peer rebuild (its Lua and the server together). The browser engine is not touched by it, but the Lua is
shared, so the harness wants both images from one commit. Not run with a real engine.
