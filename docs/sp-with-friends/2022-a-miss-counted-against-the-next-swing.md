# 2022: a miss that met nobody here was counted against the next swing

- **Where:** `puppet.lua` `swungLeft` (finding 1918), found in its review.
- **What:** a copy counts the swings of your own that met it and wait for the simulator's verdict. A miss the simulator rolled for a
  swing that met nobody on this page (the copy stood elsewhere) took the count below zero; of the next two swings under way only
  the first hit was then noted.
- **How to reproduce:** a slow line; the simulator's body met a swing that went past the copy; then two quick hits.
- **Who:** scripts with OnPCHitMe or HitOnMe, for one hit. The sound of the miss was right. **Severity:** low.
- **Fix (OT3-3117):** the count stops at zero.
- **Proof:** Lua runner, one check: five notes instead of six before. Not played.
- **Left as it is:** such a miss that arrives while one real swing is under way takes that swing's place, and its hit is not noted.
  The next hit is.
- **Ships with:** the engine image (client Lua).
