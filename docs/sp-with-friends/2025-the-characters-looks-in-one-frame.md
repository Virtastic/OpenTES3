# 2025: the character's own looks all fell into one frame

- **Where:** `identity.lua` `INTERVALS` / `nextAt` (browser, player script); `quests.lua` `itemVarsTick`, `diffReactions`.
- **What:** the look (1 s), the gear (0.5 s), the numbers with books and spells (1 s) and the pack (2 s) all start at a login and were
  set again from "now", so they came due together and stayed together. Finding 712 gave the global scripts' jobs a moment each; the
  player script was left out, and so were the item scripts (5 s) and the faction reactions (10 s).
- **Cost:** in the model 243 of 6000 frames did two or more of the four. The longest frame made 3858 calls into the engine and makes
  3612 now (300 stacks): the pack's own look is most of it, so the gain in time was inside the noise of a busy laptop. It is a small one.
- **Who:** everybody. **Severity:** low.
- **Fix (OT3-3157):** six more moments in `shared.BEATS`. The first pass after a login stays whole.
- **Proof:** `wasm-build/lua-tests/lumps.lua`: no two of the four in one frame in 6000 (the old script: 243), none later than its period;
  `cellpoll.lua`: no two of all the twelve moments in one frame. By hand, not kept as a check: 150 random changes to the pack and the
  health bar sent the same bodies in the same order for every kind of message with the old scripts and the new. Not played.
- **Left as it is:** the bars (0.25 s), the quick look for new things (0.25 s) and the effects (0.1 s) may still meet any of these.
- **Ships with:** the engine image (client Lua).
