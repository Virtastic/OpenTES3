# 1903: when the simulator is back, everybody who was hurt meanwhile gives the thud of a blow at once

- **Where:** `scripts/mp/puppet.lua`, `MP_Pose` (the arming anew) and `MP_Stats`.
- **Who:** everybody near a fight when the simulator restarts. **Severity:** low (a restart of the simulator is rare).
- **Ticket:** OT3-3076. What finding 1900 left out.

## What the player notices

The simulator was away for a while; people near you fought on. It comes back, and in the same second those who are hurt jerk and thud, and draw the
weapons they have in their hands.

## Cause

While the simulator is away the page runs its people itself, and their copies keep their script. The first pose afterwards takes them over again. Finding 1900
passes over the first bars a script hears, and this script had heard some long ago: the simulator's number was compared with what the page's own fight had
left. The same with the weapon (finding 1902).

## Fix

The taking over marks the next bars and the next word on the weapon as first ones. The rule is finding 1900's: a blow of this moment and a death are still
heard, and so is every later loss.

## Proof

Lua runner, "finding 1903": two checks, both failed before. Found by reading; not heard in a game. Needs an engine rebake (client Lua). The live build
of 9 December has the thud.
