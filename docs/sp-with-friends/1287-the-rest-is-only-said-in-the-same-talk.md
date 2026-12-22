# 1287: a clan friend was credited to a stage where the speaker sends every vampire away, and their clan line was over

- **Where:** `server/tools/scan-quests.mjs` (`SAME_TALK_STAGES`, phase-quests.json `journey`).
- **What:** two vampires of clan Aundae look for Dhaunayne's family. Sinyaramen takes the potion from the first one (VA_VampChild
  70) and talks on: his grandfather Vilandon, the ring. Party credit put the second one at 70 as well. But Sinyaramen says the
  rest only in the conversation in which he gets the potion. Whoever comes to him at 70 hears "I will not speak with your kind,
  vampire", and that is all. No VA_VampChild 80, so no 120, and without that no other contract of the clan.
  Mastrius is the same at VA_VampCurse 20: he greets a vampire below 20 and above 20, but has no line at 20 itself. The general one
  against vampires comes instead, and the talk ends or he attacks.
- **How to reproduce:** both at VA_VampChild 60 to 66, in a party in the Gateway Inn; one gives him the potion. The other cannot go on.
- **Who:** two vampires of one clan in a party. Alone: not affected. **Severity:** high for them: the clan's line is lost.
- **Fix (OT3-2595):** the two stages are each character's own (the `journey` list of finding 111): the friend gives him their own potion
  and has the whole conversation. The stages after them (80 and on) already were.
- **As in the original:** who ends the conversation there themselves, or loses the connection in the middle of it, is turned away too.
- **Proof:** `sametalk1287.test.ts` goes through every line of the vampires' quests in the retail files with the engine's own filters and
  fails when a stage like these can be credited (it named these two before the fix). A search over all other quests found no more.
  Scenario s2128 (written, never run) has Sinyaramen for two players. Not seen in a browser.
- **Ships with:** a peer image build (tables). No engine rebake.
