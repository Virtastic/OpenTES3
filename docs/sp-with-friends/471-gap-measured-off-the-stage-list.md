# 471: a friend who stood beside the writer was told to catch up

- **Where:** `server/src/core/quests.ts` (`creditGap`, `creditParty`).
- **Who:** two or more friends who play a quest in step, wherever it passes a stage by. Alone: not affected.
- **What:** the rule `[rules] partyCredit = "adjacent"` (the default) credits only a member one stage behind, so that nothing a
  skipped stage did can be missing (OT3-278). It read "one stage behind" off the quest's whole stage list and never looked at
  where the writer stood. TR_Bamz reports to the Palace (12) or to the Temple (15, 17) and then goes on to 50: both friends at 12,
  one writes 50, and the other "skipped" 15 and 17. They were told to catch up and not credited, and as every later stage
  was further away still, they got no more credit for that quest. Many of the stages between are ones nothing in the
  game writes (TR_DBAttack 40, A1_11_ZainsubaniInformant 10), so there was nothing to catch up on.
- **How wide:** every quest plan of the matrix, on the retail files, with both friends at each step's previous stage: 202 steps refused
  over all presets, 43 of them in 35 plans of main and tribunal. OT3-1463 had fixed one shape of it (the other arm of a script's if/else).
- **Severity:** high for a party (the friend must play the rest of the quest again on their own; the quest itself can still be done).
- **Fix (OT3-1960):** a member at the writer's previous stage, or past it, skips nothing the writer did not skip, and is credited.
  Unchanged: a member behind that stage is refused, a writer who had no stage of the quest before proves nothing (the stage list
  decides), and a stage that is always the member's own (dream 108, body 110, journey 111, ending choice 093) is never jumped.
- **Consequence, for the maintainer to know:** an ending is shared from further back too, failures included. Over the quest plans of all
  presets, 192 endings that no plan plays can now reach a friend in step across a gap: 92 follow a death (the party shares the kill, so the
  friend's target is dead as well), 73 are a speaker's line, 17 an answer, 10 a script. Before, the same endings were shared only from the stage
  just before them. The one case where the writer's pick closed an open choice for the friend is finding 473; ship the two together.
- **Not repaired:** characters already refused keep the stage they have.
- **Proof:** `questcredit.test.ts` "finding 471" (fixture), `questaudit-mq.test.ts` "a friend who stood where the writer stood" (every
  plan, through the real `Quests` class: 202 refusals before, 0 after). Both fail without the fix. No scenario. Server only (peer image rebuild).
