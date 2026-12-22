# 1272: two friends on different sides of Raven Rock: party credit moved one along the other's side and ended their Factor line

- **Where:** `server/src/core/quests.ts` (`creditParty`, `onSideOf`), `server/tools/scan-quests.mjs` (`stageSides`, new;
  `phase-quests.json` `globals.<index>.side`), `server/src/phase/effectcheck.ts`.
- **What:** at CO_Choice each player sides with Falco (`ColonySide` 1) or with Carnius (2). Finding 093 keeps that choice each
  player's own. But CO_4, CO_5, CO_7, CO_10 and CO_11 are played by both sides, with other stages in them, and party credit did
  not ask whom a line was said to. The friend was moved to the other side's stage, and their own man asks for his exactly:

| the leader hears | the friend stood at | what the friend lost |
|---|---|---|
| Carnius: CO_10 110 | 90, with Falco | Falco wants CO_10 at 90, then at exactly 100: no guards to hire (CO_11), no later quest of his |
| Falco: CO_10 100 | 90, with Carnius | Carnius wants 90, then 110 or more: the same for his side |
| Falco: CO_4 30 or 40 | 20, with Carnius | Carnius asks smith or trader at exactly 20: his question is gone, and the settler never comes |
| Falco, to Carnius's man: CO_5 65 | 60, with Falco | Falco pays at exactly 60: neither he nor Carnius has the next line |

- **How to reproduce:** two friends in a party at Raven Rock, one on each side, both at CO_10 90. The one with Carnius reports to
  him. The other's journal says so too, and Falco has nothing more to say.
- **Who:** parties whose members chose different sides and stay together. **Severity:** high: a faction line that ends for good.
- **Fix:** a side is a global that two endings of one quest set differently (093's rule; over the retail files only
  `ColonySide`). The scanner names, for each stage, the side that every line writing it asks for, in the line itself or in the
  question it answers. A friend who is not on that side is not credited the stage. They get the helper's gold, and hear their own
  man's line themselves. Friends on the same side share as before.
- **Proof:** `server/test/stagesides1272.test.ts`: the rule, and on the retail data the list for the five quests and the four rows
  above. The second test fails without the check in `creditParty`. Not seen in a browser yet.
- **Not repaired:** a character already moved past their side's stage keeps it (staff can set the journal back).
- **Ships with:** a peer image build (server and tables). No engine rebake. OT3-2500.
