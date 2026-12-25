# 618. Every NPC of every held cell cost the sim peer 26 calls into the engine a frame, asleep or not

- **Where:** `openmw/files/data/scripts/mp/actors.lua` (`actorsByCell`, `broadcastCell`, `actorPose`);
  new binding `mp.streamBody` (`openmw/apps/openmw/mwmp/luabindings.cpp`).
- **Who is affected:** everyone once players stand in more than about eight separate places. One peer keeps
  real speed up to about 72 held cells; the next area waits in the queue.
- **Severity:** high for a full world; no wrong behaviour, only frame time.
- **Ticket:** OT3-2094. Follows findings 610 and 516.

## Cause

The peer sends a pose for every actor of every held cell in every frame. To build it, and to find out that
nothing else had changed, it asked the engine for one property at a time: the id six times (a new string
each time), the content file, the cell, the count, position, rotation, two speeds, stance, attack, death.
An NPC that sleeps or stands still cost the same as one in a fight.

## Fix

One call returns everything that can change, with a number that stands for the actor. What cannot change
(its id, whether it comes from a content file, NPC or creature) is asked once and remembered until the
actor has been gone for a minute. The pose table is filled again instead of made anew.

The poses and events that go out are the same, in the same frames, so nobody sees a difference. If the call
fails for an actor, that actor is read the old way. Applying the recorded deaths now runs before the
actors are read, because it can move a body and the reading has to see that.

## Proof

- `wasm-build/lua-tests/heldcost.lua` (Lua runner): an idle actor costs at most 2 calls a frame. The code
  before fails it with 30 (this model also counts the parts of a cell).
- The same file runs 12 random lives of 400 frames with 60 actors both ways (walks, turns, fights, spells,
  deaths, cell changes, rooms, teleports, vanishing bodies, a call that fails): same events and same poses
  in every frame. Seven deliberate mistakes in the new code each make it fail.
- `server/test/streamstamp.test.ts` pins what the C++ call returns and in which order.
- **Host benchmark, not the real peer:** the real script under LuaJIT with stand-ins for the engine, 500
  actors in 160 cells, ten runs each in turn on a busy laptop. Median 13.2 to 5.1 microseconds per actor per
  frame (best 10.7 to 4.5): 6.6 ms a frame down to 2.6.
- **Not measured:** a real peer. The syntax gate passed; the C++ has not run.

Needs an engine rebake (Lua) and a peer rebuild.
