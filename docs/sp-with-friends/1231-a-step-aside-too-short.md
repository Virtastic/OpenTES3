# 1231: a slow walker before something wide stepped aside for ever and never got round

- **Where:** `openmw/apps/openmw/mwmechanics/obstacle.cpp`, `mwmp/blockedwalk.hpp` (`stepAsideSeconds`, `hasGotRound`).
- **What:** what finding 523 left. A blocked walker steps aside for one second and goes on. For a slow one that is 60 units, which
  is not enough to get past a cart. The step was then forgotten, so the next was as short.
- **The 236 of 4,000 streets still stuck after 523, by cause:** 141 are closed (no gap a body fits through), 36 leave less than 8
  units to spare, 59 have a comfortable way round.
- **Who:** escorts, companions, travellers. **Severity:** medium.
- **Fix:** the first seven steps are as before. Each further round of seven is a second longer, to 5 seconds or 300 units, until
  the walker has got past. What a step may not do (523) is asked in every frame, as before.
- **Proof:** `server/test/blockedwalk.test.ts`, the real `obstacle.cpp`: 185 stuck instead of 236 (141 closed, 33 tight, 11 with
  room). Over an edge, in deep water, in lava: 0. Walkers that are not blocked: 751,720 frames, not one different.
- **Not fixed:** the closed streets, on purpose: nothing walks through a thing. People are finding 1232.
- **Needs:** peer rebuild; engine rebake for single player. OT3-2496.
