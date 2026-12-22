# 1271: a friend who missed the end of Karrod's duel was barred in Helseth's throne room, and other stages that rest on a count the friend never made

- **Where:** `server/tools/scan-quests.mjs` (`stageNeeds`, new; `phase-quests.json` `globals.<index>.need`),
  `server/src/phase/effectcheck.ts`, `server/src/core/quests.ts` `creditGlobals`.
- **What:** party credit hands on what the line of a stage SETS (finding 087), not what it ASKS FOR. When a line asks for a story
  global that only a script on the writer's own client counts or sets, a friend who was not there keeps it at 0 and is still moved past
  the line.
- **The worst case:** `KarrodDoorScript` bars both doors of the throne room while `KarrodFightStart` is 3 and `KarrodBeaten` is 0. The
  friend gets the 3 with TR_Champion 70. If they drop or are elsewhere when Karrod goes down, and come back to Helseth's side in time
  for 80, they stand at 80 with `KarrodBeaten` 0: "This door has been barred from the outside while the duel is in progress". The ways
  out are to beat Karrod up in front of the guards, or a teleport spell or scroll.
- **The other stages** (all lines that write the stage ask for it, and no stage hands it on):

| stage | global | what the friend lost |
|---|---|---|
| BM_FrostGiant1 80, 81 | `trollsdead` 8 | Krish has nothing to say to them, and the way up into Karstaag's castle stays shut |
| CO_13 20 | `colonynord` 10 | Raven Rock's guards and Falco still speak of the attack |
| CO_9 30, 40 | `carniusloc` | the place where Carnius meets the guard is rolled per player: their own guard stood elsewhere |
| TR_ShrineDead 115 | `shrinecleanse` | the shrine counts as not cleansed |
| TR_Blade 45 | `museumdonations` 2 | the museum counts their gifts from 0 |
| MS_CrimsonPlague 10, 40 | `plagueactivate`, `plaguestage` | Nerile Andaren does not speak of the plague |
| HT_Monopoly 100, B7_TelvanniHort 60 | `monopolyvotes`, `telvannidead` | the count behind the stage |

- **Left out on purpose:** what a line asks about the speaker as they stand there (race, purse, the glove or helm they wear, vampirism,
  the werewolf) and `RedoranMurdered`, a charge the councillors lay on the one who killed.
- **Severity:** high for the throne room, medium for Karstaag, low for the rest.
- **Fix:** the tables name such a global with the least value asked for. A credited friend below it takes the writer's own value
  (`KarrodBeaten` 2, because Helseth's next lines ask for 2), and never one lower than their own.
- **Proof:** `server/test/stageneeds1271.test.ts`: the rule, and on the retail data the whole list and both the Karrod and the troll
  case; the second fails without the change in `creditGlobals`. Server and tables: peer image rebuild. OT3-2434.
