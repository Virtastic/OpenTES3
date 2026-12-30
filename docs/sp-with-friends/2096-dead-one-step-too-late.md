# 2096: a friend killed somebody, and my quest asks after that death only one step back

**Mended in January (OT3-3199), unbuilt, not played. Severity low.**

- **Where:** `story-kills.json` has the least stage at which somebody asks after a death (`asks`), not the last; `storyGoesOnWith` in `server/src/core/content-table.ts` reads it.
- **What:** Falco asks after Gamin Girith's death at CO_3 10 and at no other stage. A friend at 20 needs Gamin himself (30). The rule sees "asked for from 10 on" and shares the death. The friend has no way on.
  Hecerinde the same: Habasi asks after the death at TG_BalmoraDefenses 5 and from 50 on, and a friend at 10 or 20 needs Hecerinde's own word (50).
- **In the original:** the same dead end for one player, by their own hand.
- **Who:** the friend beside the killer; a friend elsewhere and a stranger keep the person. Only when somebody kills a quest's speaker without an order, on a quest both have (decision C on OT3-2380).
  **Severity:** low (rare; the journal of that quest stops).
- **How found:** the rule asked over the tables for all 214 people who both die for a quest and speak in one, then the conditions of the source read. 11 rows of unordered deaths came out; these two were read to the end.
  Tul (MV_FakeSlave 55) is the third, known from [1856](1856-the-friend-on-the-other-road.md). The other eight were not read.
- **Fix:** the scanner writes down the stages on the way at which nobody asks after the death (`mute` in `story-kills.json`; not one last stage, since Habasi asks twice with a gap between). At such a stage the quest does not want the
  death, and a friend who still has to speak with the person keeps them.
- **Whom it is for, read from the conditions of the source:** besides Gamin Girith (20) and Hecerinde (10, 20) also Bivale Teneran (HH_IndEsp3 10), Joncis Dalomax (IL_RescueKnight 10), Ralen Tilvur (HH_GuardMerchant 10), Dangor
  (FG_ElithPalSupply 10), Novor Drethan (FG_DissaplaMine 10), Fevyn Ralen (EB_Invisible 20 to 90) and Trebonius (MS_Apologies 7). Tul is [1856](1856-the-friend-on-the-other-road.md).
- **Only while the friend still needs them:** a word they still have for the friend in a quest under way, or a death that counts from a later stage of one. The first form kept nine people for a friend with neither (the writs at 90, Bivale
  Teneran at HH_IndEsp3 50, Ralen Tilvur at 50, Elvil Vidron at 60, Trebonius at MS_Apologies 10): the friend would have seen somebody alive who has nothing more to say. They are shared, as on the live server.
- **Not for somebody with a quest's thing on them,** when both friends still have to speak with them (Brallion's ring): both came for it, and the death is shared.
- **Proof:** `questaudit-sides.test.ts`, "finding 2096" (the retail files), `questscan.test.ts`. The test "friends on the same quest still share its kill" looks at the last stage before each death and names the one person who differs there: Im-Kilaya at MV_SlaveMule 95 and 112, whose thanks for Rabinna are still to come. (Until 25 December it named Fevyn at 90, written by hand; its first assertion was red, so that list had never been compared.)
- **Needs:** peer image with new tables.
