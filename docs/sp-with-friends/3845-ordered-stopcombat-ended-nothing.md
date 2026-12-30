# 3845: A quest script's "stop fighting" ended nothing on the simulator

| | |
|---|---|
| Ticket | OT3-1063 |
| Where | `scripts/mp/shared.lua` `stopCombatKeeps`, `scripts/mp/companion.lua` (`stopcombat`), `mwmp/luabindings.cpp` `forgetStruck` |
| Who | everybody whose quest script says StopCombat, and everybody near a fight that a script ordered |
| Severity | high: an NPC goes on fighting after its script has ended the fight; at Raven Rock Falco Galenus is killed by the attackers the player has already beaten, and the quest fails (CO_12 200) |
| Status | fixed, unbaked (peer Lua and peer C++) |

## What

s1341 on the January candidate (28 December 2026). B struck Capiton Popillius and Cimber Valerius, who got copies of
their own in B's world, and killed both. The originals had been told to leave Falco alone (finding 136) and the
simulator logged the order, but they and Baslod struck him 30 times until he died.

## Root cause

`stopCombatKeeps` (finding 064) answered "keep it" for anything that is not a Lua table. The engine hands an AI package
over as userdata, so every package was kept: no ordered StopCombat, and no stand-down of finding 136, has ended a fight
since 1 December. The checks used tables and passed.

A second cause was waiting behind it: an actor remembers whom it struck or who struck it (`HitAttemptActor`) as long as
it fights anybody. `Actors::engageCombat` counts an actor among its own allies, so that memory begins the ended fight
again. Finding 1866 met the same thing for a paid fine.

## Fix

- The filter asks only for the package's type.
- `mp.forgetStruck(actor, foe, npcs)` drops the memory of the one the fight was with (with `npcs`, of anybody who is no
  player). A fight with another player goes on, as before.

## Proof

- Lua runner: the finding 064 checks now hand over userdata; two of them (the fight with the reporter, the fight with an NPC) fail on the old code.
- s1341 on the next build.
