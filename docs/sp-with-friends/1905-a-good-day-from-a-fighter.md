# 1905: somebody in the middle of a fight wishes you a good day as you come in

- **Where:** `scripts/mp/actors.lua` `applyAiPackage`, `mwmechanics/actors.cpp` `updateGreetingState`, `mwmp/puppets.cpp` `doingsUnheard`.
- **Who:** everybody who comes in where an NPC fights another player or walks with one. **Severity:** low.
- **Ticket:** OT3-3079. The rest of findings 1233 and 1752.

## What the player notices

You come through the door. The guard who is fighting your friend turns to you and greets you, or says an idle line between two blows.

## Cause

The page plays the greetings for the copies, half a second after the player is in reach. What a copy is really doing comes from the simulator: whom it walks
with and whom it goes to arrest (findings 1233, 1752) after a round trip or more, a running fight after 1.5 s. And that it fights another player was never
counted as being busy: the target is not known on this page, so the copy looks idle for as long as the fight lasts.

## Fix

- Whoever the simulator says is fighting is busy, on every page, whoever it fights: no greeting and no idle line, as in the original.
- A copy greets only when the simulator has said what it is doing, and waits for that 2 s at most. Once it is known, half a second as ever. In single player
  nothing changes.

## Compared with the original

Everybody in reach greets by themselves, there and here: five people at the door can be five greetings, and neither engine has a limit. That was left alone.

## Proof

Lua runner, "finding 1905" (one of two checks failed before), and `server/test/greetwait1905.test.ts` (the engine's half read in the source; failed before).
Found by reading; not heard in a game. Needs an engine rebake (client Lua and C++). The live build of 9 December has the fault.
