# 2023: the whole pack was written out every two seconds to find it unchanged

- **Where:** `identity.lua` `packTick` (browser, player script).
- **What:** every 2 s each stack of the pack became a table and all of them one long sorted text, in one frame, and the text was
  compared with the last one. Nearly always it was the same.
- **Cost, measured** natively in Lua 5.4 on the laptop, without the time inside the engine (`identity.lua` as it was, a model pack):

  | stacks | before | calls into the engine | now, unchanged | calls |
  |---|---|---|---|---|
  | 40 | 0.6 ms | 600 | 0.03 ms | 280 |
  | 100 | 1.9 ms | 1500 | 0.1 ms | 700 |
  | 300 | 6.1 ms | 4500 | 0.3 ms | 2100 |
  | 1000 | 24 ms | 15000 | 1.0 ms | 7000 |

  The browser's Lua is slower than that and a weak laptop slower again: with a big pack a frame every 2 s came late.
- **Who:** everybody, more the more they carry. **Severity:** medium on slow machines; no wrong behaviour.
- **Fix (OT3-3129):** the stacks are compared one by one with the last look, without making anything; the text is made only when a
  stack reads differently, or when the last declaration has to be said again.
- **Proof:** `wasm-build/lua-tests/packcost.lua`: 40 random lives (stacks come, go, wear, change places; a declaration forgotten, a
  trade, a reconnect) with the comparison and without it send the same events in the same ticks; a pack nothing happens to is asked
  at most 9 things a stack (14 before). The old script fails the second; with the soul left out of the comparison the first fails. Not played, not measured in a browser.
- **Left as it is:** a burning torch in the hand changes at every look, so the pack is still written and sent every 2 s then. The
  quick look for new things (every 0.25 s, 4 calls a stack, 0.2 ms with 300) stays.
- **Ships with:** the engine image (client Lua).
