# 467: a credited friend was moved past the only line that starts their duel, estate, ritual or contract

- **Where:** `server/tools/scan-quests.mjs` (`ownEngineStages`, phase-quests.json `journey`).
- **Who:** a party member one stage behind. Alone, or beside strangers: not affected.
- **What:** some lines start a script that only the one who heard them can run, and the quest goes on only through it:
  - **TR_Champion 20** starts KarrodMovement, the only script that sets KarrodFightStart, and it fights the player. A friend
    credited 20 had KarrodFightStart 0 for ever: the King's duel line (70) never came, and TR_Blade asks for TR_Champion 100.
    The Tribunal main quest was stuck.
  - **CO_Estate 40** is the site the player picks: three lines set `factorestate` 1, 2 or 3 on Aldam Berendus, and
    ColonyEstateTimer waits on it. A credited friend had no site and could not be asked again: no estate, no CO_Estate 50.
  - **BM_WolfGiver 110** starts RitualTransform, which changes the player's body. A werewolf friend was told of the cure and
    kept the disease.
  - **Merc_Calvus 11** is 250 gold for a contract. His hire line asks for stage 1, so the friend could never hire him.
  - **MS_ScrollSales 30** starts a script with an order that has no ref (it means Ahnia).
- **Severity:** high (the Tribunal main quest; the Factor's estate).
- **Fix (OT3-1872):** a stage every writer of which starts such a script is the member's own, in the same `journey` list and with
  the same refusal as finding 111. The friend says the line to the same NPC in their own world, as before. A script counts
  when it writes a stage or sets a story global, and either cannot be handed on (466) or tests a local the writer's own
  line sets on the speaker.
- **Proof:** `questcredit.test.ts` "finding 467"; `questaudit-mq.test.ts` over the retail files (fails on the old scanner).
  Peer rebuild (tables). No engine rebake.
