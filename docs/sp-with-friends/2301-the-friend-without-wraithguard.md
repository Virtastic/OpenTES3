# 2301: the friend who never got Wraithguard

- **Where:** party credit (server `src/core/quests.ts` `creditMember`, unchanged); tables `phase-quests.json` (`tools/scan-quests.mjs`, the list `slips`).
- **What:** Vivec tells anybody how to defeat Dagoth Ur (B8_MeetVivec 55); that line asks for no stage. He offers Wraithguard only to who is
  below 50. One of two friends asks him that before either has taken Wraithguard. Party credit put the other at 55 as well, from
  30, 34, 36, 38 or 40, and from then on Vivec has nothing for them but his farewell.
- **How to reproduce:** two party members before Vivec at B8_MeetVivec 30. A picks "defeat Dagoth Ur" first. B asks for "business".
- **Who:** two friends at the last meeting of the main quest. **Severity:** high: Wraithguard is what the end of the main quest is played with. It takes a
  talker who has heard the words "defeat Dagoth Ur" before (Nibani Maesa says them) and asks that first.
- **In the original too:** the talker loses Wraithguard by it themselves. That is left alone; only the friend is kept out of it.
- **Fix (OT3-3378):** 55 is in the list of finding [1851](1851-a-friends-mistake-was-mine-too.md): each asks Vivec themselves. For a friend who has
  50 that is how it was before (50 and 55 are two endings, finding 094).
- **Proof:** `server/test/wraithguard2301.test.ts` on the retail files through the server's credit code: from all five stages the friend
  stays, takes Wraithguard and then the 55. Seen before the fix in the model on the real server: the friend ended at 55 without it. Played: `s2234` on 36aaf16f6, 24 December, 21:39 UTC, VERDICT 2301 PASS (`rc-36aaf16f/z0way-on.out` 111).
- **Ships with:** a peer image build (the tables are made in it; no server code changed). No engine rebake.
- **Since when:** not live. The live build refuses these as a gap (each skips a listed stage). Finding
  [471](471-gap-measured-off-the-stage-list.md), new with the Christmas build, credits a friend who stands where the writer stood.
