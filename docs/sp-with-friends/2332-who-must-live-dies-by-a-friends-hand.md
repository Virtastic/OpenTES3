# 2332: who must stay alive for my quest dies by my friend's hand, and my quest has failed

- **Where:** `storyGoesOnWith` in `server/src/core/content-table.ts` (whose death it is, finding [1180](1180-friend-lost-the-giver-my-quest-killed.md)).
- **State:** mended for a friend who has no part in the quest (OT3-3381, January); unbuilt, not played. Two friends who are both on it: built behind a switch that is off, see below.
- **What happens:** a friend in my party kills somebody whom my quest wants healed or left alone. The death is mine as well, and the quest has failed for both. Somebody with a word to say in my quest is kept for me (1180); these have none, a spell or
  a script moves the quest on:

| who | quest | what it asks for |
|---|---|---|
| Lette | TT_CuringTouch | cure her |
| Bulfim gra-Shugarz | TT_Compassion | cure her |
| the kwama queen of Gnisis | IL_GnisisBlight | cure her |
| Assantus Hansar | TT_MinistryHeathen | let him live |
| Gureryne Selvilo | MS_Performers | play beside her |
| the bear | BM_Beasts | save it |

- **Who:** a friend in the same party, in the same place. A stranger's blow does nothing to me. **Severity:** low: the friend has to strike somebody who harms nobody, or hit them with a spell meant for others.
- **In the original:** the same blow by one's own hand ends the quest in the same way.
- **How it was found:** the server's rule asked over the retail tables (Lette and Bulfim); the others by reading the tables. Not played.
- **Fix:** the scanner marks a death that ends a quest for nothing while an end somebody alive brings still gives something (`harm` in `story-kills.json`: Lette's 200 against 100). If every death still ahead in a friend's quest is of
  that kind and nobody who struck is on that quest, the friend keeps the person, as they keep everybody else they need (1180): they see the body while they stand with the killer, and the living one in their own world afterwards.
  By the tables this is the six above, and people whose quest is all but done (brought home, the thanks still to come). An order carried out (Lugrub, Meryaran, Darns Tedalen) is shared as before.
- **Both on the quest** (decided by the maintainer on 24 December): both friends are on the quest and one of them kills. The rule "friends on one quest share its deaths" is held by a test over all quests (`questaudit-sides.test.ts`). The quest has then failed for both.
  With `[rules] partyFailure = "killer"` the bad end is the killer's alone: the friend keeps the person, whether they have a word left or not. By the tables some 45 people (Lette, Din, Paur Maston, Dandsa, the other pilgrims and traders of the roads). The
  ending itself was not handed on before either (finding 505). An order carried out stays for both, and so does the death of somebody with a quest's thing on them (Brallion's ring): both may be after it. The default is `"shared"`, as before.
- **When the leader is the killer,** `"killer"` helps only together with `partyTarget = "needed"` or `"story"`: the friend leaves the place, comes back beside the leader, and the room is lent to them, with the person alive in it. With `"leader"` they find the leader's body
  there whenever the two are together, and must come alone. The config check warns of that pair.
- **Nor covered:** a friend who has not begun the quest. The giver then tells them of the death.
- **Proof:** `mustlive2332.test.ts`; `questaudit-sides.test.ts`, "finding 2332" (the retail files).
- **Needs:** peer image with new tables.
