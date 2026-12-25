# 1971: a friend who ran as a werewolf overshot every stop on your screen and walked back

- **Where:** `openmw/apps/openmw/mwclass/npc.cpp` (`getMaxSpeed`, `getRunSpeed`), read by `scripts/mp/puppet.lua`. New: `mwmp/puppetpace.hpp`.
- **What:** you see a friend run as a werewolf, claws not raised. Whenever they stop, their copy runs on and walks back.
- **Who:** whoever sees a player or an NPC run as a werewolf with nothing in hand (Bloodmoon). **Severity:** medium (looks only).
- **Live:** yes, by reading: `getMaxSpeed` is the original engine's, and the copy's steering has used the run speed since long before 8093645c. Not looked at on live.
- **Cause:** a werewolf runs 1.3 times faster (`fWereWolfRunMult`). The engine adds that in the top speed, not in the run speed. The page orders a
  copy a share of the run speed, so the copy went 1.3 times as fast as it was told.
- **Fix:** for a copy the 1.3 is part of the run speed, and is not added again. Every other body, the player's own and the simulator's, goes as before. No cost per frame.
- **Measured** in the model of `slowview.lua` (4 s of running, 1.5 s standing), units walked back a minute:

  | Pictures a second | Before | After | A plain runner, for comparison |
  |---|---|---|---|
  | 60 | 153 | 25 | 11 |
  | 30 | 235 | 87 | 59 |
  | 12 | 364 | 134 | 87 |

- **Left:** a werewolf's copy that levitates does without the 1.3 and stays about 4 % behind.
- **Proof:** `server/test/puppetpace.test.ts` (the rule compiled), Lua runner, the checks "1971" (they show the copy with the engine's new number; the engine itself is not in them).
  Not seen in a game.
- **Needs:** engine rebuild. **Ticket:** OT3-3133.
