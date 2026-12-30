# 2744: two Redoran friends bring Varvur Sarethi home, and only the one who reports is promoted

- **Where:** `standing` of `phase-quests.json`, made by `server/tools/scan-quests.mjs` (findings 086 and [1855](1855-no-standing-for-the-friend.md)).
- **State:** mended (OT3-3728), in the build of 1 January; the tests are green; not played. By reading, the live release has it. Read by a second pair of eyes.
- **With finding [2684](2684-only-one-of-two-was-raised-by-sarethi.md) in the same build** `HR_RescueSarethi` 100 and `HR_OldFlame` 110 are each friend's own to take: nobody is credited, and the friend asks Athyn or Hlaren Ramoran and is paid by the line
  that is theirs. What this page's mend still pays is `HH_Odirniran` 100 and `B7_TelvanniHort` 70.
- **What happens** (before either mend)**:** both friends stand at `HR_RescueSarethi` 70. One reports to Athyn Sarethi and gets 5 reputation with Redoran and one rank. The other is credited with stage 100 and gets neither. If they ask Athyn themselves, he has
  another line for them from 100 on.
- **How to reproduce:** two members of House Redoran in one party on the quest. Bring Varvur home; one reports, the other stands beside. Compare rank and reputation.
- **Who:** every pair of friends who play House Redoran together, unless both report at the same moment. **Severity:** medium: no quest stops, but a rank is missing, and later errands and promotions ask for it. It can be earned the usual way.
- **Root cause:** credit hands on the least that any line of the stage gives. Six lines write this one: Athyn's thanks to a member (5 and a rank), his thanks to a stranger (nothing), and four of the talk about the Hortator (nothing).
  A member who is not yet asking for the Hortator (`A2_6_Incarnate` below 50) can only hear the first; one who is can hear that talk too. Finding 1855 leaves out the lines that nobody on the quest can hear; it does not ask for the House, nor for the stage of another quest.
- **The same fault elsewhere,** searched by program over all steps of the three games:

| Stage | What the friend does not get | |
|---|---|---|
| `HR_RescueSarethi` 100 | 5 with Redoran, one rank | this page |
| `HR_OldFlame` 110 | 10 with Redoran | known since 1855 |
| `B7_TelvanniHort` 70 | 4 reputation | main quest; in practice only for a friend at 50, whom another councilor has already counted |
| `HH_Odirniran` 100 | 10 with Hlaalu instead of 5 | when both have brought Vedelea to safety (stage 70); found while mending |

  `Town_Aldruhn` 45 and `BM_MoonSugar` 30 look alike, but there two answers to one question give different things. The friend has not answered, and the least is what the rule intends. Losses are never handed on (`MV_BountyHunter` 130,
  `MV_RunawaySlave` 105 and 140, `BM_MoonSugar` 20).
- **Fix:** the scanner lists the lines of such a stage with what each asks for and gives (`thanks` in `phase-quests.json`). At the credit, `server/src/core/roadgifts.ts` takes the lines the reporter can have said and the friend could have heard, and hands on the
  least of these: once per character and stage, to members of the House only, and never a rank the line itself would refuse.
- **A stage a script writes as well** is left out: whoever has it from there heard no line. The three games have none.
- **Still less than the reporter:** eight stages, by their nature: answers to a question, how many rats or guards, and who was told (Bero 5, Curio 10 at `HH_BeroSupport` 100).
- **A friend of the House beside a reporter who is not of it** is paid too, once, and never a rank the line itself would refuse them (decided on 25 December, `5a0f97ee4`): they were there, and Athyn would have thanked them.
  Not when the reporter told it as the Hortator: that talk gives nobody anything.
- **Who has already missed it** does not get it back. The character's record looks the same for a credited stage and a reported one. Only the server's log tells them apart (`quest.party_credit`, by player name), as long as it is kept.
- **Proof, green:** `server/test/standingroads2744.test.ts` (the rule, the server's credit, and by program every line of the three games that gives reputation or rank) and a case in `questscan.test.ts`.
- **Needs:** server image with new tables, no engine rebake.
