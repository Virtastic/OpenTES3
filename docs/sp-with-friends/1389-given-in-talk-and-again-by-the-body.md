# 1389: what somebody had handed over in talk was given a second time when they were killed

- **Where:** `server/src/core/questloot.ts` (`settle`), `server.ts` (`hadInTalk`), `server/tools/dialogue-fights.mjs`
  (`handOversOf`), `gen-content-table.mjs` (`handsOver`).
- **What vanilla does:** there is one item. Sigvatr's line takes Pinetear off him and gives it to the player; his body has none.
- **What happened:** the quest items of a killed NPC are paid to those the kill counts for, from the game data. That knows what
  the person carries, not that they gave it away.
- **What the player notices:** they talk Sigvatr into giving Pinetear, kill him, and hold two. Kolfinna's last line asks for exactly one,
  so "Retribution" does not end. A player gets out by dropping one, if they guess it. Elsewhere it is a second belt, ring or
  key: 44 people in the three files hand over a quest item they also carry (Movis Darys, Hisin Deep-Raed, Trebonius, Pemenie,
  Karrod, King Helseth, Ienas Sarandas).
- **Who:** everybody, alone or with friends. **Severity:** medium: one quest stops, the rest are second copies.
- **Evidence:** the quest matrix agent's model of the game against the real server (`server/bots/questmodel.ts`, bm_retribution stops at 100);
  the lines read in the retail files. Not seen in a browser and not looked for in the live log.
- **Fix (OT3-2622):** the content table lists who hands what over and which stages those lines write. A character whose journal has such
  a stage had the item, and the body pays none, also when it was used up, sold or handed in since, and when the stage came
  from a page that had closed. A friend credited with the talk has theirs from the talk. Who never had it is paid once.
- **Where the journal does not say it, what the pack holds decides.** Read in the files, four people: Sottilde can have her code
  book back, one of Brallion's two lines writes no stage, and the stages of the Grand Inquisitor's key and Severia Gratius's
  sword are also written without the item.
- **Proof:** `handedover1389.test.ts`, 9 of 9: five of them failed without the rule or its fix for the spelling of a quest's name.
  The quest model with the retail tables: bm_retribution blocked at 100 without the new table, played to its end with it. Not played
  in a browser.
- **Left:**
  - Trebonius killed after he gave the potion (MS_Apologies): his line does not take it off him, so the second one is right.
    Killed before, his potion is paid at the death, and the quest ends at 100, not 110: the original leaves that to who searches him.
- **Second part (OT3-2622), for those four:** when a line of whoever they are talking to gives the item, that is noted with the character, and struck
  off when it leaves their pack in a talk with the same person. So one that was sold or used up is not paid again either, and Sottilde has hers
  back. The note is made while the talk is open; a report that comes again after a dropped line leaves it to the pack, as before.
- **A body that lies there for everybody:** the simulator's copy of the person never gave the item away. It is off the copy of the body
  of whoever had it in talk, from the death on; the others find it as before. Four new cases in `handedover1389.test.ts`. Written, not run; server image only.
- **Needs:** a server and tables (peer image) rebuild. Without the new table nothing changes.
