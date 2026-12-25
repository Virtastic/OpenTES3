# 1181: a friend a step behind lost the quarry, or somebody they had still to meet

- **Where:** server `src/core/content-table.ts` `storyGoesOnWith` (the rule of [1180](1180-friend-lost-the-giver-my-quest-killed.md));
  scanner `tools/scan-quests.mjs` `killStages` (`story-kills.json`, new field `from`).
- **What:** 1180 asked only whether the dead had a line for the bystander *at the stage they are at now*. Two friends still lost
  their quest by standing beside a kill:
  - **They need the person at a later step.** Im-Kilaya dies for MV_SlaveMule while the friend is at MV_RunawaySlave 10: the friend
    brings the slave to him at 35 or later, and he is dead.
  - **Their quest cannot count the death yet.** Many deaths write a stage from the dead's own script, once, and only for who has
    come far enough (`OnDeath`, then `GetJournalIndex IL_KnightShield > 50`). With the leader at 60 and the friend at 30, Draramu
    Hloran died for both and wrote 80 only for the leader. The friend's quest could not be finished: nobody left to kill.
- **How to reproduce:** two friends in a party on IL_KnightShield, one at 60, one at 30; the first kills Draramu alone.
- **Who:** friends who are not on the same step. From the retail files: 49 people who are killed for one quest speak only at a later
  step of another; 43 people and creatures have a death that counts only from a step after the first (Draramu Hloran, Velyna Seran, Erna
  and Brandr, Uncle Sweetshare, Bolvyn Venim, the vampires' cattle). **Severity:** medium to high: the quest is lost, but only
  for a friend who is behind and strikes no blow.
- **Fix (OT3-2334):** a line at a later step of a quest under way counts as a story that goes on (of a quest not begun only when the
  killer's quest asked for the kill, as in 1180). The scanner writes from which stage on a death counts (`from`), and a friend
  before that stage keeps the quarry. Friends for whom the death does count share it as before.
- **Proof:** `sides1180.test.ts`, two "finding 1181" cases on the real server with four clients (both failed before);
  `questaudit-sides.test.ts`: nine pairs of the retail files (five failed before: Im-Kilaya, Draramu Hloran, Velyna Seran,
  Uncle Sweetshare, Erna) and Krish for a human still on the way to him (failed before), and that friends at one step still share every kill;
  `questscan.test.ts` "from which stage on an OnDeath block writes". Not seen on a real peer.
- **Not changed:** who strikes a blow owns the kill, at whatever step they are, as in the original. A guard written before the
  `OnDeath` as an early `return` is not read (the death is then shared, as before).
- **Ships with:** a peer image build (server and tables). No engine rebake. With an older table the first half still works.
