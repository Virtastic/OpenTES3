# 2701: every topic ever asked about is looked at again every second

- **Where:** `quests.lua` `diffTopics` (browser, global script), once a second in one frame.
- **What:** what was left of finding 2024. The texts are no longer built, but the page still asked the engine for every topic in the
  journal and for the number of its answers, and had the engine write out the whole list of known topics only to count it. Nearly
  always nothing had changed. It grows with the topics asked about, so with the time played (OT3-3207 looks for such a thing).
- **Cost:** finding 2024 measured what is left at 0.7 to 1.4 ms and 516 calls, natively, for a late character, the engine's own time not
  in it. Not measured in a browser.
- **Who:** everybody, more the longer they have played. **Severity:** low to medium on slow machines; no wrong behaviour.
- **Fix (OT3-3591):** `mp.topicStamp()`: one call that answers with a number over how many topics are known and, for each topic in the
  journal, how many answers it has and which came last. The number of the last whole look: nothing is asked. When it has changed,
  the newest answer of each topic is asked for at once and not at every tenth look, so an answer that took another's place is said
  within a second, not within ten. An engine without the call: as before.
- **Proof:** `wasm-build/lua-tests/lumps.lua` (a career of 200 s with and without: the same said, once and never later; twenty quiet
  seconds ask nothing), `server/test/streamstamp.test.ts` (the fields). Written, **not run**; not compiled, not played, not measured.
- **Ships with:** the engine image (C++ and client Lua).
