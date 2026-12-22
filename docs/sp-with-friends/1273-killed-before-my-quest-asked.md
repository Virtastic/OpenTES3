# 1273: a friend some steps behind stood by while the leader killed somebody the friend's quest still needed alive

- **Where:** `server/src/core/content-table.ts` (`storyGoesOnWith`), `server/tools/scan-quests.mjs` (`story-kills.json`, the new
  field `asks`).
- **What:** finding 1180 spares a friend who only stood by when the dead still has something to say to them. It does not when a
  quest of the friend's wants the death as well and the leader is on it too. Whether it does was read from any line that asks after
  the death, without looking at the stage from which that line is said. CO_9a: Carnius asks after Hroldar's death from 50 on. A
  friend at 10 needs Hroldar himself (only his words write 20). When the leader killed Hroldar at 70, he was dead for the friend too,
  for good. CO_10 wants CO_9a at 90, so all that Carnius still had for them hung on it. One way round is left in CO_9a: Tirvel Balen
  answers "report" (a word of Carnius's briefing) at any stage and writes 40, if he still lives for the friend and the friend thinks of
  looking for him without Hroldar.
- **How to reproduce:** two friends in a party on Carnius's side at CO_9a 10. One reloads the page while Hroldar speaks to the other,
  comes back at 10 and goes along to the end. Afterwards they look for Hroldar.
- **Who:** a party in which one member is some steps behind on the same quest and strikes no blow. Over the retail files 13 people can
  be lost this way. Those that write the next stage themselves, or are the quest: Hroldar (CO_9a), Foryn Gilnith (MV_DeadTaxman 10 to
  60), Saprius Entius (IL_ProtectEntius 10, 40), Malexa (MV_CultistVictim 10 to 40), Athelyn Malas (MS_CrimsonPlague 10 to 40), Marcel Maurard
  (EB_Actor), Daren Adryn (Romance_Ahnassi), Elbert Nermarc (MS_ScrollSales), Vorar Helas (MV_SlaveMule 10).
- **Severity:** high: the person the next step depends on is gone. Read from the tables for all but Hroldar; only CO_9a was played (without
  the engine), and there the way round above was found.
- **Fix:** the table says from which stage on somebody asks after the death (`asks`: the journal test of that line). Below it the friend's
  quest does not want the death yet, so 1180's rule holds: they see the NPC die and lie there, and find them alive once they have left
  the place. It is not 1181's `from`: a death that a line counts is still there later, so a friend with nothing left to hear shares the kill
  as before. Friends at the stage that asks share it too, and so does whoever struck a blow.
- **Proof:** `questaudit-sides.test.ts` "finding 1273" over the retail files: eight people, each at a stage before (all eight lost without the
  change) and at the leader's stage (shared as before); `questscan.test.ts` for the field. Found by the walk that plays every Raven Rock quest
  with a friend who drops at each step. Not seen on a real peer yet.
- **Ships with:** a peer image build (server and tables). No engine rebake. OT3-2508.
