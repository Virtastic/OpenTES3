# 2549: he carried a thing somebody wants, so my friend's kill was mine as well

- **Where:** the last line of `storyGoesOnWith` in `server/src/core/content-table.ts` (finding [1180](1180-friend-lost-the-giver-my-quest-killed.md)).
- **What the player sees:** a friend kills Vedam Dren for the land deed. I stand by, and am in the middle of a quest that he moves on. He is dead for me too, and my quest has stopped.
- **Root cause:** 1180 keeps such a person for the friend. One exception was left: a kill no quest asks for, of somebody who carries a quest item, is shared by two friends with *any* unfinished quest in common, because the friend may have
  come for the thing. It did not ask whether the friend's own quest still needs the person.
- **Who:** friends in a party, side by side. **How many,** by the retail tables: 14 people who carry what the killer's quest is for (Vedam Dren, Baren Alen, Gavis Velas, Erna the Quiet, Sovor Trandel, Galtis Guvron, J'Zhirr and others;
  the list is on OT3-3427), and by a plain murder 61 of the 70 who carry a quest item and have a line in a story. **Severity:** medium, rare.
- **Fix (OT3-3427):** the exception does not count while a quest the friend is on still needs the person's word. The friend sees the body as long as they stay and finds the person alive in their own world. The thing is not lost to them: they get
  it by talk, or from a fight of their own (the server pays it to whoever has the death).
- **As before:** both still within the same lines of one quest share the death and each gets the thing; whoever has nothing more to hear from the person shares it too.
- **Vivec** is on the ticket's list as well. The rule is the same for him; whether a friend can finish the back path with their own Wraithguard afterwards was not run.
- **Proof:** `carriesathing2549.test.ts`, `questaudit-sides.test.ts` "finding 2549" (the retail files). Not played.
- **Needs:** peer image (server).
