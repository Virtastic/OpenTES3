# 592: after a rest the NPCs around the sleeper jumped about, and a friend's spells ended on their screen

- **Where:** the engine: `Actors::rest`, `Actors::fastForwardAi` (`mwmechanics/actors.cpp`), `CellStore::rest`
  (`mwworld/cellstore.cpp`).
- **What:** when a player rested, waited, travelled or trained, on that player's screen only:
  - every wandering NPC near stood on another, random spot of its path grid and then walked or snapped back;
  - spells running on friends and NPCs aged by the hours rested. One hour is 120 seconds of spell time, so a
    friend's Invisibility, Chameleon, Levitate or Light was gone from the sleeper's screen while it still ran;
  - after a sleep the health bars of wounded NPCs rose and fell back at the next report.
- **Who:** anyone who rests with other bodies in range. **Severity:** low (looks wrong, changes no state).
- **Reproduce:** wait an hour in a tavern and watch the patrons.
- **Root cause:** a rest runs over every body in range, right for a world that rested as a whole. On a client
  they are copies of people the hours did not pass for.
- **Fix (OT3-1945):** the three loops skip a copy (`MWMP::isPuppet`). The sleeper, single player and the sim
  peer are unchanged. A player's own followers do sleep, on the peer (finding 591).
- **Proof:** by reading, plus a source check in the Lua runner (failed first). It checks that the skip comes
  before the work, not the running engine. s1843 plays it and is unrun. Needs an engine rebake.
