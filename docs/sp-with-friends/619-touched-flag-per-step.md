# 619. Each physics step cleared a flag on every solid object of every held cell

- **Where:** `openmw/apps/openmw/mwphysics/physicssystem.cpp` (`stepSimulation`), `object.cpp`; new
  `stepcollisions.hpp`.
- **Who is affected:** the sim peer, once players are spread over many places. Clients run the same code with
  far fewer cells loaded.
- **Severity:** medium for a full world; no wrong behaviour, only frame time.
- **Ticket:** OT3-2113.

## Cause

Scripts can ask whether something walked into an object (`GetCollidingPC`, `GetCollidingActor`). The answer
counts for one physics step, so every step cleared the flag on every object, for the handful that had been
touched. Morrowind has about 115 solid objects per outdoor cell (counted in `Morrowind.esm`), so 162 held
cells are up to 18,600 objects, spread over memory.

## Fix

The flag is stored with the number of the step it was set in. A flag from an earlier step reads as not set, so
nothing has to be cleared. The count moves on at the same place the clearing was, also in a step that solves
no movement, so scripts get the same answers.

## Proof

- `server/test/stepcollisions.test.ts` compiles the new code with the host compiler and compares it with the
  old way over 3,000 random steps, also with two threads touching one object. It pins that the step no longer
  walks the objects. Both tests failed before the change.
- **Host benchmark, not the real peer:** 18,630 objects, 3.2 to 4.1 ms a step before; 8,280 objects (72 cells),
  0.15 ms when they are still in the processor's cache and 1.4 ms when they are not. After: under 0.001 ms.
- **Not measured:** a real peer.

Needs a peer rebuild. The engine compiles the same file, with the same behaviour.
