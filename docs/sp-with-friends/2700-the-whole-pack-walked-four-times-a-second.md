# 2700: the whole pack walked four times a second to find it unchanged

- **Where:** `identity.lua` `packTick` (every 0.25 s: has a count gone up or down?) and `packLook` (every 2 s: is the pack as it was
  declared?), `quests.lua` `carried()` (every 5 s: which things in the pack have a script?). Browser.
- **What:** each look asks the engine for every stack and then three to five things of each stack, one call at a time, and each stack
  is a new handle for the collector. Nearly always nothing had changed. The cost grows with the pack, and the pack grows with the
  time played (one of the things OT3-3207 looks for).
- **Cost:** estimated by reading, not measured: 300 stacks are about 1000 calls into the engine a look, at about 2.4 µs a call in the
  browser 1 to 2 ms, four times a second, in one frame each time.
- **Who:** everybody online, more with a full pack. **Severity:** low to medium on slow machines; no wrong behaviour.
- **Fix (OT3-3590):** `mp.packWatch(actor, states)`: one call that answers with a number over all stacks (which, how many; with
  `states` condition, a light's time left, charge and soul). The number of the last look: the pack is not walked. A look after
  which a fall was still held over (OT3-726) is always followed by a whole one. Nothing is seen later than before: the looks come as
  often as they did. An engine without the call: as before.
- **Not helped:** with a burning torch or a recharging ring in the pack the look every 2 s walks as before (its number changes).
- **Proof:** `wasm-build/lua-tests/packcost.lua` (40 random lives give the same events in the same ticks with and without; a quiet
  pack is not walked), the item locals' block in `run.lua`, `server/test/streamstamp.test.ts` (the fields). Written, **not run**; not
  compiled, not played, not measured.
- **Ships with:** the engine image (C++ and client Lua).
