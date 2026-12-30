# 1855: the friend got Trebonius's gifts for the Telvanni councilors, but not the 20 guild reputation

- **Where:** `server/tools/scan-quests.mjs`, `standing` and `raises` of `phase-quests.json` (findings 086, 736).
- **What:** credit hands on the least any line of a stage gives, so that nobody gets more than the stage always gave. A line that only somebody outside the
  quest or past its end can hear counted too. Trebonius thanks who has finished MG_KillTelvanni once more, and that line gives nothing. So the friend
  got the amulet and the staff, but not the 20 with the Mages Guild. Finding [504](504-friend-past-a-picked-reward.md) mended this for items and spells, not
  for the standing.
- **Can the friend still earn it?** No. Their quest is over; Trebonius's repeat comes first from then on.
- **In the original:** one player alone always gets it.
- **How to reproduce:** two Mages Guild members in one party, both sent after the councilors by Trebonius. One reports; look at the other's reputation in the guild.
- **Who:** friends in one party on this quest. **Severity:** low (late in the guild, and rare).
- **Fix (OT3-3121):** the standing and the player's own numbers (reputation, skills) are judged by the lines a friend on the quest can hear, as items are.
  Over the retail files this changes MG_KillTelvanni 100 and MT_DB_Darys 110 (5 with the Morag Tong). The second reaches nobody today: that ending
  hinges on a death and stays each character's own (505).
- **Known, left (mended with [2684](2684-only-one-of-two-was-raised-by-sarethi.md)):** HR_OldFlame 110. Hlaren Ramoran gives 10 with Redoran to who comes from 50, and nothing to who already had it at 100. A friend at 50 is
  credited 110 without the 10. The tables hold one gift per stage, not one per road to it.
- **Proof:** `questscan.test.ts` "finding 504" (failed before), `slips1851.test.ts` on the retail files through the server's credit code. Not played.
- **Not repaired:** who already finished without the standing does not get it.
- **Ships with:** a peer image build (tables). No engine rebake.
