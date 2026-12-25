# 713. The combat-music script asked the engine four things about every NPC and creature in every frame

- **Where:** `scripts/omw/music/actor.lua`, in `openmw/files/data` and in the page's copy under
  `fsroot/resources/vfs`.
- **Who is affected:** everyone, single player included; only frame time.
- **Severity:** low.
- **Ticket:** OT3-2116.

## Cause

OpenMW's own script tells the music who is fighting whom. It has an early exit for an actor in no fight,
but asked first whether the actor was dead and whether it was near, so each cost four calls into the
engine a frame. After finding 710 it was the largest per-actor Lua left on a client: 140 calls a frame
for 35 NPCs, where their copies' own script makes 35 while they stand.

## Fix

The early exit comes first. An actor that is dead or far away and has no targets says nothing on either
path, so the order does not matter for what the music hears.

## Proof

`wasm-build/lua-tests/framecost.lua` (`musicChecks`): two calls instead of four, and in 300 random lives
(deaths, distance, weapons drawn, flight, targets, pauses) the same events in the same frames as with
OpenMW's order. The gain, about 0.1 to 0.2 ms a frame in a town on a slow machine, is estimated from the
number of calls and has not been measured.

Needs an engine rebake (client Lua).
