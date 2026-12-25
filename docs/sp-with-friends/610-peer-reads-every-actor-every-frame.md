# 610. The sim peer read every actor in full every frame, though nothing had changed

- **Where:** `openmw/files/data/scripts/mp/actors.lua` `broadcastCell`; new binding `mp.actorStamp`
  (`openmw/apps/openmw/mwmp/luabindings.cpp`, `streamstamp.hpp`).
- **Who is affected:** everyone, once many places are occupied. The peer's one main thread is the
  wall (docs/CAPACITY-2026-11-16.md): 30 players over 20 places held 499 actors and ran about 12
  frames a second instead of 20, so every NPC moved and fought in coarser steps on every screen.
- **Severity:** high for 100 or more players; not visible with a few.
- **Ticket:** OT3-1933.

## Cause

The stream sends an actor's bars, worn items and `ActorDisposition` (base disposition, Fight, Flee,
Alarm, combat memory, AI package) only when they change. It found out by reading all of it into Lua,
building strings and comparing them. The interval between two checks (0.25 s, 0.5 s) was only armed
when something **had** changed, so an actor nothing happened to was read again in the next frame:
about 57 engine calls per actor per frame, more than half of them for unchanged facts. For a creature
two of the calls (`isWerewolf`, `getBaseDisposition`) also threw a C++ exception every frame.

## Fix

`mp.actorStamp(actor)` returns three numbers: the bars as the stream rounds them, the worn records
with the werewolf form, and the values `ActorDisposition` carries. The stream reads an actor in full
only when a number differs from the one of its last full read. Arming the interval on every check
would have been simpler, but would have delayed each change by up to half a second.

What a player sees is the same: same events, same bodies, same frames. The only input the engine
cannot see is the list of crimes that clients claimed to the holder; `actors.mindGen` counts those.
A cell somebody enters (`catchUpCell`) still gets every actor's state again.

## Proof

- `wasm-build/lua-tests/peerstream.lua` (Lua runner): 600 frames of random changes to every field,
  a death, a script's resurrection, claimed crimes and catch-ups, once with the stamps and once with
  the full read every frame. The two event logs are identical. An idle actor costs no read. On the
  old code the idle check fails with 4,520 reads in 100 frames of 4 actors.
- `server/test/streamstamp.test.ts`: the hash (host C++), and that the stamp covers every field.
- Host benchmark (the real `actors.lua` under LuaJIT, engine bindings replaced by stand-ins of the
  same shape, loaded laptop): 86 to 22 microseconds per NPC per frame, 68 to 23 per creature.
- **Not measured:** the real peer. At 499 actors the benchmark's saving would be 22 to 32 ms of a
  frame that cost about 85 ms. The next soak has to show it.

Needs a peer rebuild, and an engine rebake because the browser bakes the same scripts.
