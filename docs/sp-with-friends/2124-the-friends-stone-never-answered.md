# 2124: a friend was given the beginning of a Skaal ritual, and their own stone never took the end of it

- **Where:** `server/tools/scan-quests.mjs` (`scriptCreditLocals`, the tables), `server/src/core/stuckrepair.ts`.
- **What:** Bloodmoon's main quest BM_Stones: six standing stones, each with a ritual (BM_Water, BM_Earth, BM_Trees, BM_Beasts, BM_Sun, BM_Wind). A stone writes
  its ritual's 10 and sets its own `doOnce` to 1. When the errand is done it asks for `doOnce == 1` before it writes 100 and counts the stone.
  A friend beside the one who touched the stone was credited the 10, and their own `doOnce` stayed 0. Beside the leader at the end they are credited the 100 as well;
  alone they can click the stone for ever.
- **How to reproduce:** two friends at a stone, one touches it. The other does the errand and comes back without the first.
- **Who:** friends who do the rituals together and are not all there at the end of one. **Severity:** high: the main quest stops (BM_Stones 80 needs all six).
- **Root cause:** credit hands on a script's local only where the table names it. The table named locals that another script reads (394), that stop a second reward (786), and
  `companion` (787). It did not name a local that the same script asks for before its next stage.
- **Corrected on 28 December 2026 (s2429, played):** the six stones never did this. The 10 is the first step of its quest, and a friend who has not started a quest is not
  given its first step (OT3-90, `questcredit.test.ts` "never started the quest: not eligible"). They get the helper's gold and open the stone with their own hand. The mend holds for what comes later in a quest, the horker of
  BM_Water 50; for the stones and Malacath's 10 its rows do no harm and are not used.
- **Fix (OT3-3237):** the scanner names a local that a script sets with a stage and asks for before another one, when nothing sets it any more once the stage is written.
  On the retail files: the six stones, `moving` of the horker that shows the way to the cave (BM_Water 50), and `state` of Malacath's statue (DA_Malacath 10).
- **Characters from before:** a ritual between 10 and 99 with nothing remembered by its stone is put right at the login. Only the stone writes the 10, always with the local, so
  nobody else can look like this.
- **Proof:** `scriptlocalcredit786.test.ts` "2124" (the rule; on the retail files the friend's own stone, played, takes the errand), `stuckrepair942.test.ts` for the login. Failed before. Not played with two browsers.
- **Needs:** server rebuild (tables). In the live build 8093645c: yes.
