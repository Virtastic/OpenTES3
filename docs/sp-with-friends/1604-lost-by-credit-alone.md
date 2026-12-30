# 1604: the quests a friend loses by party credit alone

- **What:** a friend in the party is credited the leader's stages. Some stages shut a door for good: the person goes away, or only says goodbye from then on.
  A player alone has always been through that door first, because a step on the way asks for it. A friend can be carried past that step.
- **Found with:** BM_CariusGone, on the late-friend walks (`latejoin2757.test.ts`). This page is the search for others in all three games.
- **Result:** two quests, one of them a side quest, and two votes of the main quest that end no story. No guild quest was found.
- **Severity:** medium. The rest of the main quest and of Bloodmoon can still be finished. **Status:** the proposal below was decided by the maintainer on 24 December and is built behind `[rules] partyHoldSteps`, which is off by default; unbuilt, not played.
- **The live build** has the same credit rules, so it has this too (read, not tried there).

## The list

| Quest | Line | Shut by | What is missing | Another way? | How far proven |
|---|---|---|---|---|---|
| BM_CariusGone, from 30 to 100 | Bloodmoon, main | BM_Draugr 100 | Tharsten Heart-Fang's greeting ends in goodbye, and 100 is his line. Later, BM_SkaalAttack 20 switches him off. The report at the fort (105 or 110) asks for 100 | None | Played: the friend still gets 30 from the villagers, never 100 |
| BM_SadSeer, all of it | Bloodmoon, side | BM_CursedCaptain 40 | Geilir offers "my only friend" only while the Captain quest stands at 30 or lower | None | Played: the friend cannot begin it |
| B5_MorvaynHort and B5_VenimHort, from 20 | Main quest, votes of House Redoran | B5_RedoranHort 50 | Once the friend has the title, Brara Morvayn's line writes nothing. Without her 50, Bolvyn Venim does not go on to 30 | None for the votes. The friend avoids it by asking Brara again after Sarethi's word and before the title | Played on the main quest walk |

**How a friend gets past, and a player alone does not:**
- BM_CariusGone: the villagers' line for BM_Trial 30 asks for BM_CariusGone 100. The friend is credited 30.
- BM_SadSeer: Geilir's line for BM_CursedCaptain 40 asks for BM_SadSeer 40. The friend is credited 40.

**What it costs:**
- BM_CariusGone: the end of the quest. The rituals, the hunts and the end of Bloodmoon still have their lines (counted). While it stands below 100, most villagers of
  the Skaal only say goodbye, until BM_WildHunt 100.
- BM_SadSeer: the quest, and Geilir's telling of the future.
- The two votes: the friend finishes the rest of the main quest (played). B8_All_Hortator asks for the three titles, not for the votes. A friend who belongs to House
  Redoran loses the short way to Archmaster (Athyn's line at B5_VenimHort 50). The duel of HR_Archmaster is still open by the data; that was not played.

## Checked, and not lost

| Quest | Looked shut by | Why it is not lost |
|---|---|---|
| A1_10_MehraMilo (main) | A2_4_MiloGone 1 | Mehra Milo still answers "nerevarine cult" after the move, and that line writes 50 (played) |
| A1_6_AddhiranirrInformant (main) | A2_6_Incarnate 54 | Her greeting offers an apology or 300 gold, which leads to 60 |
| B4_HeartFire, B4_WarAxe, B4_Robe (main, gifts) | B4_KillWarlovers 41 | Whoever carries the gift can still give it; the main quest does not need them |
| TR_Champion 30 (Tribunal, main) | TR_Blade 30 | King Helseth's line leads to 100 |
| TR05 to TR09, Tienius Delitian's errands (side) | TR_DBAttack | He only says goodbye until TR_DBHunt 100, then he talks again |
| Imperial Cult, the "I failed" entries | The task itself at 50 | The next task begins from either one |
| CO_1, CO_3 (East Empire Company) | CO_3 to CO_11 | Most of these doors hang on the colony's own day counter; findings 468 and 1272 deal with that |

A few entries inside a side quest can also be passed over: BM_WolfGiver_a, and the talks with the family in TR09_Journalist. The quest itself still ends.

## Shut in the original too

Here a player alone can shut the same door by going ahead, so it is not a fault of the party. A friend who is carried only gets there sooner. No change is proposed.

| Line | Shut by | What goes with it |
|---|---|---|
| Fighters Guild | FG_KillCronies 15 or 100 | Lorbumol's tasks: FG_SilenceTaxGirl, FG_KhajiitBounty, FG_DebtStoine (the first and the last played) |
| Fighters Guild | FG_BigBosses 110 | Sjoring's FG_KillBosses |
| Fighters Guild | FG_SilenceMagistrate 100 | The start of FG_DebtStoine |
| Mages Guild | MG_Guildmaster 50 or 100 | Trebonius's MG_KillTelvanni and MG_Dwarves, and MG_SpyCatch 80 |
| Mages Guild | MG_Telvanni 100 | The start of MG_Dwarves |
| Thieves Guild | TG_KillHardHeart 100 | Stacey, who leaves: TG_BitterBribe, TG_BrotherThief, TG_EnemyParley, TG_Hostage |
| Thieves Guild | TG_BrotherBragor 100, TG_BalmoraDefenses 100; TG_SS_ChurchPolice 60 | The start of TG_VintageBrandy; the start of TG_SS_Generosity1 |
| Morag Tong | MT_Grandmaster 110 | Eno Hlaalu, who leaves, with every writ and thread not yet asked for |
| Temple | A2_6_Incarnate 50 | Every giver of the Temple refuses, until B8_MeetVivec 50 |
| House Redoran | HR_OldFlame 100 | HR_TaxCollector (played) |
| House Hlaalu | HH_EbonyDelivery 60; MS_JobashaAbolitionist 100 | HH_BankFraud 110; the start of HH_TwinLamps1 |
| House Telvanni | HT_BaladasAlly 100; HT_TheranaClothes 70 or 72 | Galos Mathendis's errands; Therana turns hostile |

Side quests of the same kind: BM_Missionary and BM_MeadHall after BM_Trial 100, BM_WolfGiver after BM_MeadHall 70, BM_MoonSugar 40 after BM_Missionary 130,
BM_Morale after BM_Smugglers 93, MS_Warlords after MS_Warlords_a 30, Town_Balmora 35 after TG_ManorKey 70.

## Built: the friend takes that one stage themselves

With `[rules] partyHoldSteps = true` a friend is not credited BM_Draugr 100 before their own BM_CariusGone is at 100, nor BM_CursedCaptain 40 before their BM_SadSeer is at 40, and no later stage carries them over it. The two are a list in
`server/src/core/quests.ts` (`HELD_BY`), as the search below found no third. Since then a third quest is in it by the maintainer's word: Adusamsi's goodbye, for a friend the Oracle has not sent (finding [1622](1622-the-oracles-thanks-lost-by-a-friend-nobody-sent.md), OT3-3430). A leader who missed a step while their line was down gets the same protection: the credit comes from a friend there too.

- **The siege, read since:** BM_SkaalAttack 20, which switches Tharsten off, reaches only somebody who has begun that quest, and it begins by a word that asks for BM_Draugr 100. So a friend who is held back is not credited it, and Tharsten stays in their own world. He
  is gone in the leader's world after the siege: the friend talks to him while the leader is elsewhere, or with the friend leading. With `partyTarget = "story"` he stands there for the friend.
- **Proof:** `heldsteps1604.test.ts` (four friends on the real server, both credit rules, with the switch and without). Not played. **Needs:** peer image only.

## The proposal as it was made

Some stages are never credited already, because they must be the friend's own: a choice, a dream, a journey (`ownStage` in `server/src/core/quests.ts`). The scan of the retail files would
add one more kind: **a stage that shuts another quest which this quest has asked for on the way.** It is held back only from a friend who has not finished that other quest.

By this list there are two such stages today: BM_Draugr 100 and BM_CursedCaptain 40.
- BM_Draugr 100: the friend stays where they are until they talk to Korst Wind-Eye. Before that they can still go and finish BM_CariusGone. If they talk to Korst first, that is their own
  choice, as in the original.
- BM_CursedCaptain 40: the friend goes to Geilir, does BM_SadSeer, and takes 40 from Geilir, as a player alone does.

**What it could break:**
- The friend falls behind the leader. The later stages of that quest are refused until they have taken the one held back, and the party message says they are behind.
- What the stage gives or shows waits as well: the way on to the siege of the village, the key to the Captain's barrow.
- A friend who does not care about the other quest must talk to Korst all the same, or do BM_SadSeer before the Captain quest goes on.
- A friend who stands beside the leader in the siege might still get BM_SkaalAttack 20, which switches Tharsten off. This was not checked, and needs a test first.
- Records already past the stage are not helped.

**The Redoran votes are not covered:** there the friend takes the first line of the title themselves, so there is no credit to hold back.

**Not proposed:**
- Holding the friend back earlier, where the quest asks for the other one (BM_Trial 30). The friend is then left behind for most of Bloodmoon's main quest.
- Crediting the other quest as well: it gives away a quest nobody has played.
- Letting Tharsten and Geilir talk again for that one character: the dialogue runs in the engine, so this needs an engine change.

## How it was counted, and what it does not see

- For every talk step of the 772 plans, every stage of another quest that the speaker's lines look at was tried: 1,949 steps judged, 123 not, because the count could not reach
  where they start. People who are switched off, moved, killed or set to fight by another quest were searched for separately.
- Then every hit was taken out that a friend cannot get into, that is never credited, that opens again, or that a player alone gets into as well. What was left was read by hand.
- **Played** means on the server code with model clients (`partydrops.ts`), not in the running game.
- **A gap that showed:** the count takes the first line of a quest for the friend's own doing. The Redoran votes slipped through there; the main quest walk found them, not the count. The other first lines that stand
  behind a choice were gone through afterwards, with nothing more found.
- The conditions of scripts were read by hand. Disposition, faction rank, items and topics not yet known were not counted.

**Ships with:** the peer image. OT3-3321.
