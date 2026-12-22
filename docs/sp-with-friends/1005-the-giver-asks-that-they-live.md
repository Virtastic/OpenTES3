# 1005: a friend who stood by when you killed Ahnia could never begin that quest: its giver only speaks of it while she lives

- **Where:** `server/tools/scan-quests.mjs` (`storyTalk`, the new `askedAlive`; table `story-talk.json`), read by
  `server/src/core/content-table.ts` (`storyGoesOnWith`).
- **What:** a kill is shared with the friend beside you, unless the dead still has something to say in that friend's own story
  (finding 1180). What the server did not look at: a line of **somebody else** that asks for the dead to be alive. Ten-Tongues
  Weerhat speaks of his offers (MS_ScrollSales 10) only while Ahnia lives. You have the quest and kill her (40); your friend has not
  talked to him yet and strikes no blow. She was dead for them too, Ten-Tongues only said that the bargains are over, and the
  quest could never begin for them. The same with Dravil in MS_Performers (Meryn sends nobody on the stage any more: a friend who
  then takes the part stays at 20 for good) and Velyna Seran in MS_Adulterer (Deldrise asks nobody).
- **How to reproduce:** two friends in a party in Mournhold. One takes the scroll quest up to 30, the other does not talk to
  Ten-Tongues. Both go to Ahnia; the first kills her alone. Then the other asks Ten-Tongues about his offers.
- **Who:** a party in which one member has not begun the quest and strikes no blow. Who strikes one has killed them, as in the
  original.
- **Severity:** medium: a side quest and its reward are lost for good for that friend.
- **Fix:** the table now also names the people whom another speaker's line of a quest asks to be alive, for a friend who has **not begun**
  that quest: they see the person die and lie there, and find them alive once they have left the place. A line above it that
  only the death lets through counts as asking too. Not where any line of the game goes on with the quest because they are dead
  ("you have done it already": Lorbumol for Rufinus Alleius). Over the retail files 116 pairs of person and quest. Friends who are both
  on the quest share the kill as before.
- **Proof:** `questaudit-sides.test.ts` "finding 1005" over the retail files (failed first: Ahnia was lost), and `questrows.test.ts`, which found it:
  MS_ScrollSales and MS_Performers played with a friend who comes in late. Not seen on a real peer yet.
- **Ships with:** a peer image build (tables). No engine rebake. OT3-2604.
