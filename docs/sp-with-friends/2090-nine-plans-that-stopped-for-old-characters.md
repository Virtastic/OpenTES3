# 2090: nine quest plans stopped for characters who had played other quests, and passed with fresh ones

- **Where:** the replay of all quest plans on the real server with two friends and with two strangers (`wasm-build/mp-scenarios/_qmcrew.mjs`,
  state 451329f78). No browser and no simulator took part.
- **Question:** would a player with a long record stand there as well?
- **Answer:** seven of nine are the game's own lines for somebody with that record; the player can go on, the replay was too strict. The two
  others, Hannat and Wulf, are real for two friends who are not equally far. It is the known rule of the leader's world, the part
  finding 1802 leaves open. No new fault in the server, nothing mended.

| plan and stage | what answered | why (retail records) | a player |
|---|---|---|---|
| ic9_argonian_not 1 | Iulus Truptor's greeting with one more choice | asks for 100 gold in the pack; the plan expects the greeting of somebody poor | the choice the plan wants (2) is on that menu as well |
| ic10_buckmoth_not 1, ic_8_nord_alms_not 1 | the same with two more choices | asks for 200 gold | the same |
| b6_curiohort 60 | Crassius Curio's menu with one more choice | asks for 500 gold | the choice the plan wants next (4) is on it |
| b8_meetvivec 25 (friends and strangers) | Tholer Saryoni does not trust you yet, Goodbye | his line asks for disposition 70. All three had joined the East Empire Company in an earlier plan (co_8); the friend who had only been credited with it had not joined, and got through. Of all your factions the one his likes least counts: Redoran alone gives +33 (78, worked out from the faction records), with the Company it is 0 (45, as the run says) | as in the original: win him over and choose again. The line that says no writes nothing |
| ht_monopoly 10 (strangers) | Aryon goes on with an open question of ht_minecure, no topics | the replay began this plan between two steps of the other one, at the same man | answers the question, then the topics are there |
| ms_hannat 1, ic30_imperial_veteran 1 (friends) | the person is not there | see below | see below |

## Hannat and Wulf

Both are hidden until a line of another quest shows them: Hannat by A1_11_ZainsubaniInformant 50, Wulf by B8_MeetVivec 50. The
friend had that in their own record (`phase.capture ... written`), but was following the leader (`phase.party_shift ... viewing party`),
who did not. So in the leader's world there was nobody. As soon as the leader had it too, the leader spoke to Hannat at once.

- **Two friends who play that stage together** both have it: the stage writes it to each of them (seen in the same log, for both quests).
- **A friend who is further along than the leader** meets nobody there while the two stand together. Tested since long:
  `partyphase.test.ts`, "A leading sees X alive, B leading sees X gone".
- **Ways out today:** the leader presses Sync Up on that friend, or leaves the place, or the friend leaves the party.
- **For the maintainer, after Christmas:** finding 1802's switch (`[rules] partyTarget = "needed"`, off) lends the room to a friend whose quest wants
  somebody dead. It could do the same for somebody the friend's quest must talk to. In all plans of the game only these two stopped for it. (Two friends in step, that is. Behind a leader
  who has finished the game it is many more, and the switch has a value for it now: [2270](2270-the-hero-leads-and-they-are-all-gone.md).)

## For the replay

- A menu is the expected one when it offers the choice the plan makes next and its line writes no stage.
- b8_meetvivec 25 needs a disposition of 70 beforehand.
- A plan does not begin at a speaker who still has an open question of another plan.
- With two friends, somebody who is shown by an earlier quest is shown to both, or the leader goes first.

**Severity:** low. **How far proven:** the runs' logs and results, and the retail records read one by one; nothing was played again. OT3-3244.
