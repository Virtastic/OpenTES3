# 2745: two friends stand before Vivec, and the Temple forgives only the one who speaks

- **Where:** the talk that gives Wraithguard, `B8_MeetVivec` 50; party credit (`creditMember` in `server/src/core/quests.ts`).
- **State:** mended on a branch (OT3-3774, commits `7cce6bb2e` and `545153a32`), for after 1 January; the tests are written, not run; not played. By reading, the live release has it. Read by a second pair of eyes.
- **What happens:** the line also changes what three factions think of the Nerevarine: Temple +10 (+6 for a member), Redoran +2, Hlaalu +2. The friend who is credited with the stage gets Wraithguard and the reputation, and not this.
- **How to reproduce:** two friends, neither of the Temple, at `B8_MeetVivec` 30. One takes Wraithguard, the other stands beside. Compare how any priest of the Temple likes each of them.
- **Who:** a friend credited with that stage. **Severity:** medium to low: nobody is stopped (no key and no later line asks for it), but every person of the Temple likes the friend 30 points less than the other, for good, because the line is
  not said again. With Redoran and Hlaalu it is 6 points.
- **Root cause:** what one faction thinks of another is each character's own since OT3-278, and the speaker's page reports it (finding [1507](1507-what-the-houses-think-of-the-nerevarine.md)). Credit had no such thing to hand on.
- **Fix:** the scanner lists the lines of such a stage with the House each is for, the value in the game's files and the change (`views` in `phase-quests.json`). At the credit `server/src/core/factionviews.ts` takes the lines the friend could have heard, and the
  least change of these is added to what the friend's record has, once. The page is told (`FactionViews`) and does not report it back.
- **The only three such stages of the three games:** this one; `HR_RescueSarethi` 100 and `B5_SarethiHort` 50 (Athyn's word with Redoran for a stranger) hand on nothing. The friend hears Athyn's own talk and has it from there; a credit would make it double.
- **A stage a script writes as well** has no row. There is one, `A2_6_Incarnate` 50: the friend's own Moon-and-Star does it again for them. A member of the Temple or of Redoran who never puts on their own ring stays without those 4. Not built.
- **An older page** has it from the next login. If it changes the same pair itself before that, the credited part is lost. Not built.
- **Proof, written, not run:** `server/test/factionviews2745.test.ts` (the rule, the server's credit, every line and script of the three games that changes such a view), a case in `questscan.test.ts`, three in the Lua runner.
- **Needs:** server image with new tables; for "at once" the next engine.
