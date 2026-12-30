# 2686: whoever gives a contract likes only the one who talks better for it

- **Where:** `server/src/core/quests.ts` (`creditMember`, new `creditLiking`), `server/tools/scan-quests.mjs` (`likes`),
  `server/src/phase/effectcheck.ts` (`stageLikes`).
- **What:** the line that pays for a contract nearly always makes its speaker like the player more as well (`ModDisposition`, +5 to
  +15 at a time). Party credit hands a friend the stage, the items, the standing with the guild, the reputation, the topics and the
  spells of that line. What the speaker thinks of them it did not. 467 stages of the retail files have such a line: Nileno Dorvayn
  gives nearly 200 points of it over her contracts, Eno Hlaalu 320, General Darius about 100.
- **What the player notices:** two friends do a guild together. One of them ends as the giver's favourite, the other is as well liked
  as on the first day: dearer lessons and goods with them, and more to pay before a line that asks for a liking (Miner Arobar's vote
  asks for 50, and his own quest gives 50; Tholer Saryoni 70; Odral Helvi 70).
- **How to reproduce:** A and B in one party, both on `HR_Courier`. A brings the news to Neminda, B stands beside. B's disposition with
  her stays what it was, A's is 5 higher.
- **Who:** friends in a party. **Severity:** low. No story is closed by it: persuasion and gold still get there.
- **Root cause:** the scanner dropped `ModDisposition` (no world effect), so nobody knew of it at the credit.
- **Fix (OT3-3616):** the quest tables list by how much the speaker likes the player more, the least any line of the stage that a
  member can hear gives. With the credit the server adds it to what it keeps of that friend and that person, once per line, and tells
  the friend's page. Only the speaker's own liking, only a rise, and not where the friend still has their own hand-in.
- **Proof:** `liked2686.test.ts` (6 tests) and "finding 2686" in `questscan.test.ts`. Green; not played.
- **The ledger** (`creditedItems`) kept 2,000 notes; with these the retail tables can make up to 1,888, and a note that falls out lets its line
  pay again. It keeps 4,000 now.
- **Left, low:**
  - a word about somebody else in the same line (`"Avon Oran"->ModDisposition -20`) stays with the one who talked;
  - a friend whose own talk with the same person ended in the last three seconds sees it on their page from their next visit, and a
    second talk before that takes it off again (finding 1703's rule);
  - two friends who choose the same line in the same moment: one of them can be liked for it twice;
  - what friends missed before this ships is not made up for.
- **Needs:** a server and tables (peer image) rebuild. No engine bake.
