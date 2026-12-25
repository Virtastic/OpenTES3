# 1854: the guards of Raven Rock, reported to one boss, counted for the friend who works for the other

- **Where:** `server/tools/scan-quests.mjs` (`stageSides`, the list of lines that can be heard), `phase-quests.json` `globals.<index>.side`.
- **What:** finding [1272](1272-two-sides-of-raven-rock.md) leaves a stage of one side to the friends on that side. It missed the end of the last quest both
  sides play: CO_11 60 is Falco's word on the guards, 70 is Carnius's. Both were still credited to a friend on the other side.
- **What the friend got:** the other boss's words in their journal for good (at 70 Falco's own 60 can no longer replace them), the other line's standing with
  the Company, and the colony's clock (`ColonyState` 13) set going before they had reported a single guard. Their own man still takes the
  report; he then pays the standing a second time and sets the clock back. One player alone reports once, to their own man.
- **Why it was missed:** two reasons, and both had to go.
  - **Answers nobody can give.** Falco has a line for answer 9 and Carnius one for 18, left over from an older numbering; no menu offers either number. A line
    without a question looked as if it were said to everybody.
  - **A menu met twice.** Falco's answer 6 and Carnius's 15 are each offered by two menus that hang on one question. The search took the second meeting
    for a dead end.
- **How to reproduce:** two friends in a party, one with Falco and one with Carnius, both on CO_11. One reports the guards to their man. The other's journal
  says so too.
- **Who:** parties whose members chose different sides at Raven Rock. **Severity:** medium (no line is lost).
- **Fix (OT3-3095):** a line that waits for an answer no menu of its topic offers is left out where the scanner asks "every line that writes this stage", as an
  abandoned script is (502). A menu met again adds nothing. Over the retail files this changes two entries of the tables, CO_11 60 and 70, and nothing else.
- **Proof:** `server/test/stagesides1272.test.ts` on the retail files, both ways round; it failed before. Not played.
- **Not repaired:** a character who already has the other boss's stage keeps it.
- **Ships with:** a peer image build (tables). No engine rebake.
