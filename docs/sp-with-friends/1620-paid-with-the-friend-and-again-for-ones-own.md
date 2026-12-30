# 1620: Paid with the friend, and once more for their own copy

- **Where:** party credit (`server/src/core/quests.ts`), the quest tables (`server/tools/scan-quests.mjs` `stageHandIn`, `phase-quests.json` `handIn`).
- **What a player sees:** two friends each carry Tarer's book. One gives theirs to Trebonius Artorius and both have his two potions
  (`MS_Apologies` 10). The other gives him the second book and has four. The same with Odral's forged deed (`HH_ReplaceDocs`): credited with
  Crassius Curio's Amulet of Domination (50), the friend sells their own deed to Rovone Arvel for the Murdrum Ring (55).
- **What one person gets in the original:** one reward. The book or the deed is gone with the first.
- **Who:** two friends on the same step. **Severity:** low (a second levitation potion and cure potion, 275 gold; or a second trinket).
- **Cause:** the friend keeps their own copy, as with every credited hand-in, and these lines ask for the copy and not for a stage that
  is still to come. [789](789-paid-twice-for-odrals-deed.md) had closed the same traitor and left the other one open.
- **Fix:** the scanner names the stages whose line stays open to whoever stands there with the thing: three in the three games. There the
  friend who holds it is credited with the stage and not with the reward: their own hand-in pays them, once, and with the deed they may
  choose their traitor, or Odral. Who holds nothing to hand in is paid with the credit, as before, but once: when the
  second friend sells their deed to the other traitor, nobody who had the first one's reward is given the second.
- **What was looked at:** all 261 lines of the three games that take a thing, pay and write a stage, by the game's own order of lines. At all others
  something else answers once the stage is reached, or the second time pays only what the credit left out (gold: `MV_BanditVictim`, `HH_BankFraud`),
  or the speaker is gone (`IC25`, `IC26`), or it is a second key to the same chest (`BM_Retribution` 100, left alone). Of the 16 scripts that take
  something and write a stage none pays a friend twice; the shrine at Koal Cave pays for every wax in the original too.
- **Left open:** a friend who lays the book or deed down before the credit is paid with it, and can pick it up and hand it in afterwards.
- **Proof:** `server/test/handin1620.test.ts` (all failed before but one: Rovone first and Crassius after was right, because the journal does not go back), and
  `server/test/friendhandsin1620.test.ts`: on the server, by the lines of the game's own files, the friend hands their own in after the
  credit (all three stages; at once, on a new page, and with the party over, for the book after the credit of 100 as well) and is paid once,
  the one who was first no more. The walk of `vivecerrands.test.ts` hands both friends' books in the same way. Not played.
- **Needs:** the peer image (server and tables). **Ticket:** OT3-3086.

## Every hand-in and every gift, so that nobody has to ask again

Two questions, for the friend who is credited beside the one who hands in or is given something. Quests of all three games.

**1. Can they be paid a second time?** *By reading:* the conditions of every line, in the order in which the game tries them, for a
friend who stands at the credited stage with their own copy. Not run, but for the rows that say so.

| What takes a thing and pays | How many | Second pay? | How known |
|---|---|---|---|
| Lines closed from the credited stage on: by their own condition, or because another line answers first. Among them the greetings of `IC11`, `IC12`, `IC15` and `IC28`, Yagrum Bagarn (`CX_BackPath` 65), Vivec (`B8_MeetVivec` 50), the Crimson Plague and the White Guar, where the friend's own copy stays a keepsake | 248 lines | no | read |
| `MS_Apologies` 10; `HH_ReplaceDocs` 50, 55 | 3 lines | yes, mended here | run: `handin1620.test.ts` |
| `MV_BanditVictim` 100, 105, 110; `HH_BankFraud` 50, 55, 60, 65 | 7 lines | only the gold, which credit never gives: paid once | read |
| `IC25` 5, `IC26` 5 (a captive set free) | 2 lines | no: the captive leaves the credited friend's world too | run on the server with two players |
| `BM_Retribution` 100 | 1 line | a second key to the same chest: left alone | read |
| Scripts and shrines that take something and write a stage | 16 scripts | no; Koal Cave pays for every wax, as in the original | read |

**2. Can they be left without something?** *Run through the credit code* (`creditserver.ts` on the retail tables), not played.

| What gives | How many | Left without? | How known |
|---|---|---|---|
| Lines that give an item and write a stage | 445 pairs of stage and gift | none. One came up (`TT_GalomDeus` 100) and is right: that line is for who never had the quest, and a friend at 10 has the hammer and the ring already | run through the credit code |
| Scripts (shrines, bodies, chests) | 34 | the dust of the clans' vampires, for everybody: [1621](1621-a-slain-vampire-left-no-dust.md), with its own table | see there |
| Gold | every line that pays it | always: credit gives no gold, by rule | the rule |

### Money that is only carried

Credit gives no gold, also not the gold one person hands over for another. A friend who was credited with fetching it and is beside the leader at the
hand-in pays nothing. One who is away then hands in alone, from their own purse: the giver has nothing more to say to them. Nobody is stuck for good. Read
from the lines; `HH_RentCollector` and `MG_PayDues` were run on the server.

| Quest | From, to | Gold in the pack | Taken |
|---|---|---|---|
| `MG_PayDues` | Manwe, Ranis Athrys (she also takes Manwe's death) | 2,000 | 1,000 |
| `IC14_Ponius` | Canctunian Ponius, Iulus Truptor | 1,000 | 1,000 |
| `EB_Invisible` | Lucretinaus Olcinius, Fevyn Ralen | 400 | 400 |
| `FG_DeseleDebt` | Helviane Desele, Eydis Fire-Eye (who also takes Desele's death) | 200 | 200 |
| `IC9_Argonian_alms` | Im-Kilaya, Iulus Truptor | 100 or 200 | the same |
| `HH_RentCollector` | Rovone Arvel, Odral Helvi | 100 | 100 |
| `HR_TaxCollector` | Hetman Abelmawia, Hlaren Ramoran | 50 or 60 | the same |

Decided on 25 December 2026: the money comes with the credit, and is handed in with it. See finding [2685](2685-the-dues-my-friend-did-not-get.md); the table above is how it was before.
