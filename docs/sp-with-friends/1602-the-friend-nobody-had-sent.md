# 1602: the friend nobody had sent met Dagoth Gares first

- **Where:** `journal` / `notYetSentTo` in `server/src/core/quests.ts`; `comesWith` in `content-table.ts`.
- **What:** Dagoth Gares is hidden until Caius sends a player to him (A2_2_6thHouse 5 switches him on). A friend in the party sees the leader's world,
  so he stands there for them too, and he speaks to anybody. His first line writes 40 whatever the journal holds. The friend was then on the quest and
  was credited up to 50.
- **Result:** from 50 on Caius answers "orders" only for 50. His orders before that (A1_1 at 18, A1_2, A1_4, A1_V, A1_11) never come again, with their rank
  in the Blades and their pay. A single player cannot get there: for them Gares is not in the cave. Read, not tested: a friend who left between his
  first line and his death would stay between 40 and 49, with no order to go and no Gares in their own world.
- **How to reproduce:** a new character joins a party whose leader is on the way to Ilunibi, goes along and lets Gares speak. Afterwards they go
  to Caius with the package.
- **Who:** a friend who joins the main quest late. **Severity:** high for them. Not caused by script classes.
- **Fix:** findings 066 and 067 already keep the death of such a person, and the use of such an object, out of a follower's story. The same now holds for
  what they say: a stage is refused, and the page put back, if the speaker stands only in the leader's world, this same quest switches
  them on, the player has not reached that stage, and the line lies past it. The friend takes the errand from whoever gives it, later or beside the leader.
  It applies to everybody a quest switches on, among them Rolf Long-Tooth and Raven Rock's Hroldar and Tirvel Balen. Nothing changes for
  a player in their own world.
- **From the review:** two lines a friend rightly heard were refused as well. (1) Any stage of the quest that touched the speaker counted as the one that
  brings them, also one that only moves them or sends them away. Ahnassi has moved house for a leader at 80; beside that leader a friend at 30 was
  refused her 40, although she stands in the friend's own world too. The same for the couples of the Mournhold matchmaker. Now only a stage that switches
  the speaker on counts. (2) Somebody the friend had let go of within five seconds counted as the speaker, also when they already talked to somebody else.
  Nothing was lost for good in either case: alone, the friend could hear the line again.
- **Left:** what else a refused line does stays done on the page. Gualtierus Spurius's deal (BM_Smugglers 93) gives a silver axe with it, and can be asked for again.
- **Known, decided, no loss:** Gares may attack whoever is talking to him: an open window protects nobody from an NPC (OT3-535 decision 4). His lines write 40 to 49 and nothing in
  the game asks for those; his death writes 50, which Caius asks for.
- **Proof:** `unsent1602.test.ts` (on the retail masters: red first at A1_1 18, now the friend plays the line to the end, and kills a Gares of their own).
  Found by the late-friend walks (`latejoin2757.test.ts`).
  Played once (`s2241`, 98b03052f, 25 December) and not judged: the scenario shut the window that Gares opens himself, and by then he fought the friend and
  talked to nobody (`busy_combat`, as in the original). Mended to ask in his own window.
  **Played: PASS** (`s2241`, 98b03052f, 25 December, 11:43): he answered in that window, his 40 was put aside for the friend, and Caius gave the first orders.
- **Ships with:** a peer image build (server only). No engine rebake, no new tables. OT3-2902.
