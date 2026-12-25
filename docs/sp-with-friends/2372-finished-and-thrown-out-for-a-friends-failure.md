# 2372: you had finished the job, a friend failed it later, and the Company threw you out

- **Where:** `otherRoads` in `server/tools/scan-quests.mjs` (the `roads` of `phase-quests.json`); rule 12a of [party-credit-rules.md](party-credit-rules.md).
- **What:** two jobs of the East Empire Company end with Falco throwing you out when they go wrong: the walk with the three miners (CO_1, stage 300 when one dies) and the colony report
  (CO_9, stage 100 when it comes too late). You have finished such a job, at 50 or 60. A friend in your party does it later, you walk along, and it goes wrong for them.
- **What happened:** party credit moved you from your finished stage to theirs, because the number is higher. The next time you ask Falco for work he throws you out.
- **What you lost:** your place in the Company. For the miners the way back costs 5000 gold.
- **In the original:** the scripts write 300 only while you are below 30, and 100 only while you are below 50. Who has finished cannot get there.
- **How to reproduce:** two in one party, one at CO_1 50, the other on the walk (20). A miner dies. Look at the first one's stage.
- **Who:** friends who build Raven Rock at a different pace. **Severity:** medium.
- **Root cause:** finding 1856 keeps a friend from another road of the quest when that road closes something they still have to gain. Who has finished has nothing left to gain, so they
  were moved.
- **Fix (OT3-3361):** a stage at which somebody throws the player out is not credited to a member who has finished the quest. In the retail files this adds exactly these two rows.
- **Proof:** `server/test/roads1856.test.ts`: the retail files through the server's own credit code, red before. Who is on the job together with the writer is still taken along. Not played.
- **Ships with:** a server build with its tables. No engine rebake.
