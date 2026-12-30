# 2696: the bride dies on the road, and nobody of the Zainab will ever name you

- **Where:** four quests of the first game: `B3_ZainabBride` (main quest), `HR_ArobarKidnap` and `HR_Stronghold` (House Redoran), `MS_ArenimTomb`. The game's own lines and scripts, not our code.
- **In the original** it is the same, but there one loads a saved game. Here there is none ([2212](2212-krish-is-killed-and-the-castle-stays-shut.md)).
- **How it comes about:** a person walks with you to a place, a beast kills them, and the original has not one line for that death. The stage stays where it is.

| Who | On which steps | Without her | Another way |
|---|---|---|---|
| Falura Llervu, from Tel Aruhn across the Grazelands to the Zainab camp | `B3_ZainabBride` 20 to 46 | 47 is written on her arrival only; Kaushad names nobody below 47, and Nibani Maesa asks for all four tribes | past the prophecy: with 50 reputation and level 20 Tholer Saryoni lets one in to Vivec all the same |
| Nartise Arobar, out of Tel Naga to the docks of Sadrith Mora | `HR_ArobarKidnap` 10 to 69 | her father gives 100 for her 70 only. Athyn's last promotion and the duel with Bolvyn Venim ask for that 100, so the house stops there | none read |
| Frelene Acques, out of the prison under the Hlaalu canton, past its Ordinators | `HR_Stronghold` 130 to 143 | Percius Mercius garrisons the stronghold at 144 only; without the garrison it is never 200, and the same promotion asks for that | none: Galsa Gindu waits for Percius. Whoever gives her the key (145) has no such trouble |
| Satyana, in the Arenim tomb | `MS_ArenimTomb` 10 to 99 | the amulet is for her alone; only that quest is lost | none |

- **Who:** everybody, alone too. A death with somebody who walks with you is yours, also when no player struck a blow ([2539](2539-the-one-a-quest-had-moved.md) leaves that as the original has it).
- **Severity:** high for whoever loses one of the first three, for good. The bride has the longest and wildest way; Frelene's is short, with guards on it. How often it happens is not known; the live server has it.
- **How it was found:** by reading. Everybody in the three games who follows a player, against every line and script that asks for or answers their death.

## Mended as decided for the next such person

The rule of 25 December (OT3-3715) covers them: a death that ends a line, no line of the original's own, not by the player's hand. So each is a new row in `server/src/phase/comeback.ts`: she rises after two game hours,
and no stage is taken back.

- **Falura and Nartise** stand where the quest had found them and can be asked to set out again: they have a line for it at every such step.
- **Satyana** (at 50) and **Frelene** (at 141) have none; they come along again by themselves. Frelene stands in her cell then, and its door is opened as the first time.
- **By the player's own hand she stays dead.** The server tells it so: the player struck her in her last half minute, and either she was fighting that player, or she stood in peace. A blow that goes astray while she
  walks with the player is none. What it cannot tell: somebody who strikes her dead on the way with one to three blows on purpose. Then she rises. 
- **Whoever lost her before this build** gets her back too, two game hours after they are next in the world. Until she stands, the record keeps her dead and only the hour is noted, so a restart takes
  nothing. It happens once for each death. The log says `comeback.risen`, who, and `older: true` for a death from before; no player's name.
- **What Falura was given** (dress, shoes, musk) lies on the first body. She does not need it again: the presents are over at 45.
- **From 47 on** she is not raised: nothing asks for her but Kaushad's thanks for the wedding, a shirt.
- **Friends:** each has their own answer. She rises for whoever is on the step and has her dead; for a friend who only came along, or a stranger, nothing changes, and she stays hidden for them.
- **Satyana** comes with the later build (`ot3-jan-risen`); the build of 1 January has the other three.
- The switch is `[rules] secondTry`, on by default.

## Looked at and left as they are

- **The original has a word for it, or a stage:** Varvur Sarethi, Delyna Mandas, Deval Beleth, Tarvyn Faren, Tenyeminwe, Huleeya, Hides-His-Foot, J'Saddha, Hannat Zainsubani (110) and all whose death a script counts. Such a quest is lost, as Bethesda meant it.
- **Sinnammu Mirpal:** her death ends the Ahemmusa's part and says so in the journal (`B2_AhemmusaKill`, `B8_Failed_Nerevarine`).
- **Fjorgeir:** the guard of the Hlaalu stronghold can fall; Maros Gimayn's death counts, not his.

- **Staff,** for a death the server does not mend: a row in [PLAYTEST-OPS](../PLAYTEST-OPS.md). Clearing the death leaves her hidden, and no command shows her; the giver's own line does, so the player has to hear it again. The last three tests of
  the file below do it on a server with a saved death; nobody has done it for a player yet.
- **Proof:** `server/test/bride2696.test.ts`: each of the three falls to a beast and is back after two hours; a friend who came along and a stranger; a killing by hand and a blow gone astray; a death from before this build over
  two restarts; past her step; every step; staff's way for each of the three. Run on 25 December: 13 of 13 green; the runs with the mend taken out are on the ticket. Not played.
- **Needs:** peer image. **Ticket:** OT3-3734.
