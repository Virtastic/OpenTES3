# 2330: my quest was over, and my friend's other ending was given to me as well

- **Where:** `server/tools/scan-quests.mjs` (`choicesAndChains`: `chains` in `phase-quests.json`), used by party credit (`creditMember` in
  `server/src/core/quests.ts`). A flaw of finding [094](094-party-credit-makes-dialogue-choice.md)'s table.
- **Ticket:** OT3-3379.
- **What the player sees:** two friends in a party do one quest out of step and end it in two ways. I have freed or killed the slaves of Abebaal
  and have been thanked (HT_SlaveRebellion 100). My friend, beside me, is thanked for the other way (110). My journal moves on to 110 as well, and I am paid
  again: 5 more reputation with House Telvanni and 1 more of my own. It says now that I did what I did not do.
- **In the original:** Mistress Felisa has a line for whoever has been thanked (`Journal HT_SlaveRebellion >= 100`), and it stands above the other thanks
  (`>= 50`). Nobody at 100 ever hears it.
- **Cause:** party credit leaves an ending alone unless the table says it goes on to a later one. The table took every line whose journal test holds at the
  earlier ending, without looking at the lines above it.
- **Who:** any party that ends a quest in two ways, each in their own time. **Severity:** low to medium: nothing is lost, but it is given twice,
  or a done quest reads as failed.

## The count (over the tables of the three retail files)

Of the 204 pairs "this ending goes on to that one", 72 are never said in the original, in 31 quests. In 4 of these the credit was refused for another
reason. The other 27:

| what the friend got | quests |
|---|---|
| paid a second time (12) | HH_EbonyDelivery (10 reputation, two rings), IC28_Urjorad (10 and 2, both Gauntlets of Glory), HH_Retaliation, HR_OldFlame, HR_MadMilk (10), HT_SlaveRebellion, HH_RentCollector, HH_BankFraud, HR_FindTharen, IL_MaidenToken, IL_Courtesy, MT_DB_Darys (5) |
| only another word in the journal, for some "it has failed" (15) | TG_BalmoraDefenses, TT_SanctusShrine, IL_GnisisBlight, FG_DissaplaMine, TT_Compassion, EB_Actor, TR08_Hlaalu, TR09_Journalist, MS_Bouncer, MS_BattleBots1, A1_1_FindSpymaster, four shops of Ald'ruhn |

- **Fix:** a line counts as "goes on" only when no line above it, of the same speaker and asking for nothing but this quest's journal, answers everybody at the
  earlier ending. The friend keeps their own ending, and gets the helper's gold as for any step that is not theirs. Lines of two
  different files are not compared (where an expansion's line stands is not known to the scan): there it stays as it was.
- **Left as it is:** the other 132 pairs. Some ask for something more, mostly a death or a thing in the pack, or the line above is said only to
  somebody the speaker likes (HH_IndEsp2): in the original one can go on to it. In six
  (TG_BrotherBragor, TG_CookbookAlchemy, FG_RatHunt, HR_GuardGuarHerds, IL_RescuePilgrim, IL_ProtectEntius) it is "that person is dead, it is over", so a friend who
  has finished well can still read that beside somebody who has not. Nothing is lost or given by it.
- **Proof:** `thankedonce2330.test.ts` (the rule; the retail tables). `outoforder2330.test.ts`: two friends on the real server with the retail tables, one of whom has done
  a part of the quest before anybody asked: HT_SlaveRebellion was wrong in 16 plays before, in none since. By hand over all 757 plans: see
  the ticket. Not played in a browser.
- **Records that have it already:** left alone. The gift cannot be told from an earned one.
- **Ships with:** a peer image build (tables). The live build 8093645c has the flaw (by reading).
