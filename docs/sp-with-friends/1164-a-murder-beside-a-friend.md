# 1164: a friend who stood by a murder lost somebody a quest they had not begun comes to later

- **Where:** `server/src/core/content-table.ts` `storyGoesOnWith` (the rule of [1180](1180-friend-lost-the-giver-my-quest-killed.md)
  and [1181](1181-friend-a-step-behind-lost-the-quarry.md)).
- **What:** in a party one kills somebody no quest wants dead, the other strikes no blow. If the dead opens a quest, they stay
  alive for the friend. If a quest only comes to them later, they were dead for the friend as well, for good. Hassour Zainsubani
  is one of them: he is the main quest's way to the Ashlanders (A1_11), and his first line in it is asked for from stage 1 on.
- **How to reproduce:** two friends in a party; A is on A1_11_ZainsubaniInformant, B has not begun it. A murders Hassour, B stands by.
  B comes back later: no Hassour.
- **Who:** parties in which somebody murders. In the retail files 65 people have lines only at a later step of some quest and a
  death no quest has a use for. **Severity:** medium: rare, and the quest is lost to somebody who did nothing.
- **Root cause:** a quest the friend had not begun counted at a later step only when a quest had asked for the kill.
- **Fix:** it counts too when no quest has a use for the death (`story-kills.json` does not know the dead).
- **Proof:** `questaudit-sides.test.ts` (eight people of the retail files) and `sides1180.test.ts` (three clients on the real
  server); the retail case failed before. Murdering
  the next speaker of every quest plan beside a friend who had not begun: 17 lost somebody with lines of their own before, 2 after
  (Brandr and Brerama Selas, see below). Not seen on a real peer.
- **Not changed:**
  - friends on that quest together still share the murder, whoever struck: the rule of 1180. In the original a murdered quest giver
    ends the quest as well, for the one player there is;
  - 42 people whose death some quest has a use for (Krish, Brandr, Brerama Selas) are judged as before: such a kill may be the job.
- **Needs:** a peer image build (server only). No engine rebake.
