# 013: A friend who cast in another cell walks into view without it: solid, unlit, falling, unshielded

| | |
|---|---|
| Category | multiplayer visuals; magic; movement |
| Severity | medium: Invisibility and Chameleon are for other people's eyes, and a friend who drank one indoors walked out solid; a levitating friend's copy fell under the streamed pose and snapped up (backlog 132), for the effect's whole duration |
| Who | every party that splits up: a friend in a shop, a cave, a tower or one cell over who casts or drinks something and then comes to you |
| Status | fixed, unbaked: cf0b4af8a (branch ot3-fan-sp1063d), engine rebake (client Lua) and peer image (server) |
| Ticket | OT3-1063 (found while closing finding 012) |

## Where

- `server/src/core/playerstate.ts` `handleActiveSpells`: since OT3-509 an active-spell op goes only to the clients in
  view of its owner (`ctx.roster.viewersAndPeers(player.cellKey, ...)`).
- `server/src/core/playerstate.ts` `syncStateOnJoin`: the only catch-up was at a JOIN, sent to the joiner whatever
  their cell. Nothing caught a client up when a player came into view later. `sendLooks` (a join, either player's
  cell change into view) carried the look and the equipment only.
- `openmw/files/data/scripts/mp/global.lua` `MP_AvatarActiveSpells`: an op for a player with no body yet returned at
  once. A body that was rebuilt (a new look, a respawn) started bare, and nothing gave it the effects again.

## What

Vanilla has one world, so whoever looks at you sees what you are under. Here:

1. A casts Light, or drinks a Potion of Invisibility, inside Arrille's Tradehouse. B waits outside.
2. A walks out. On B's screen A is solid and unlit. If A levitated, B's copy of A falls to the ground under the
   streamed pose and snaps back up every second.
3. This lasts as long as the effect does, and it is the same when B walks in to A. It is also the same when A
   joins B's area by fast travel, and when A's copy is rebuilt (a new look, a respawn).

The join catch-up was also wasted on a joiner who was not in view, because it arrived with no body to land on.

## How to reproduce

Two players in different cells (an interior and the exterior outside it). A drinks a Potion of Invisibility, then
walks out the door to B. B sees A clearly. With finding 012's glow, the same happens with a Shield: B sees no
sheath.

## Root cause

OT3-509 rightly stopped sending every potion to the whole world. The catch-up it needed, when a player comes into
view, was never added: `sendLooks` (the view-entry path, OT3-59) sends the look and the gear, not the effects. On
the client, the op handler needed a body at the moment the op arrived, and a body could be built or rebuilt a frame
later.

## Fix

- Server: `sendLooks` also hands over what the player is under (`AvatarActiveSpells` with `resync: true`) to a
  non-peer viewer. `sendLooks` runs at a join for the players in view, and whenever either player's cell change brings
  them into view. The separate join send is gone, because it went to joiners with no view and so to no body.
- Client (global.lua): an observer keeps a mirror of each player's ops (`av.observedActives`, keyed by the owner's
  instance key), whether or not a body exists. A resync replaces the mirror wholesale. A resync applied to a body
  first drops the body's temporary spells and its glows (`MP_EffectFx { reset = true }`), so a set handed over twice
  is applied once. A spawned or rebuilt body, or one the catch-up reached before it stood in a cell, gets the whole
  mirror as a resync once it stands in a cell (`activesReplayTick`). A resync plays no landing burst. A player who
  leaves the world is forgotten.

## Proof

- `server/test/avatarstats.test.ts`, "coming into view of a player hands over what they are under". B walks into
  A's view after A drank Invisibility, then A walks into B's interior: each time B gets the set as a resync. The
  late-joiner test now joins in view. Both fail on the old code.
- Lua runner, "OT3-1063 finding 013": the mirror before the body check, the deferral, the whole-set resync, the
  replay and its tick, and forgetting on leave. 3814 passed, 0 failed.
- Not yet run in a browser. After a rebake, a two-player scenario should have A drink Invisibility indoors, walk
  out, and check that B's copy of A carries the effect (`window.omw.state` puppet actives).
