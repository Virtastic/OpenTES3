# 867. After a simulator crash the world stood still 15 s longer than needed

- **Where:** `server/src/core/simpeer.ts` (`crashed`).
- **Who is affected:** everybody in the world (in the area of that simulator, if there are several), when a simulator
  that had been running dies: a crash, or killed for memory. The live log holds none in the last nine days.
- **Severity:** medium.
- **Ticket:** OT3-2269.

## What a player sees

"The world's simulation is restarting" at the top of the screen. They can walk. The NPCs near them are run by their own browser
until the simulator is back. What happens to an NPC in that time does not count: a blow waits 6 s for a simulator and is
then dropped, and one killed on the screen stands again.

## Cause

Before a simulator is started again the server waits: 15 s, then 30, 60, 120 and 300. That is for one that dies over
and over while it loads. One that had been up for hours waited the same 15 s, and only then began to load.

## Fix

One that had come up and outlived its start window is started again after 1 s. If the new one dies while it loads, the
waits begin as before.

## How long, now

| | noticed | then | together |
|---|---|---|---|
| crash or kill | at once | up to 3 s, then the load (about 11 s with the machine to itself) and the cells | about 15 s and the cells; it was about 30 s |
| hang | after 75 to 135 s without a word from it | the same | about 90 to 150 s |

These are the timers in the code and the load time noted there, not a measurement: s2013, s2014 and s2015 print the time
the world stood still. In a hang there is no notice until the restart: the NPCs stop where they are. The
75 s are left alone. A simulator that loads a large area is silent too, and a shorter limit would kill healthy ones.

## Proof

`server/test/simpeer.test.ts` "had been running": failed before the fix. The tests of the longer waits pass unchanged.

Needs a server rebuild.
