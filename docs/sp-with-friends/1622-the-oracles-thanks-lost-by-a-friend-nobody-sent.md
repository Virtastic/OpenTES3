# 1622: the Oracle's thanks, lost by a friend nobody had sent

- **Where:** `creditMember` in `server/src/core/quests.ts` (a friend in step passes over skipped stages, finding 471); the stages in
  `SLIP_STAGES` of `server/tools/scan-quests.mjs`.
- **What:** the Imperial Cult's Lalatia Varian sends a player to free Adusamsi Assurnarairan (IC27_Oracle 1). Adusamsi takes the ring and says
  goodbye in one of three ways, and is gone: IC27_Oracle_A 40 to whoever was sent, 45 to one who has the ice blade besides, 50 to whoever nobody
  sent. Lalatia thanks for 40 and more, but from 50 on an earlier line of Lalatia's comes first and goes on to the next errand (IC28_Urjorad).
- **Result:** two friends had both met Adusamsi, only one of them was sent. The other one gave the ring, and the one who was sent was credited with
  50: IC27_Oracle stayed at 1 for good, without the ring, 5 standing with the Cult and 1 reputation. The rest of the career went on. Alone nobody can
  come to 50 once they were sent. The live build 8093645c refuses the credit because stages lie between (read).
- **Who:** a player of the Imperial Cult beside a friend who is not on that errand. **Severity:** medium.
- **Fix:** 50 is the writer's own, like a slip (finding 1851); it came with findings 2300 and 2301 (73989bb74). The one who was sent stays at 10 and gives Adusamsi
  a ring themselves. 40 and 45 are shared as before.
- **Left:** if the friend nobody sent leads the party, Adusamsi is gone in the world both see; the other one meets Adusamsi again out of that party.
- **Proof:** `oraclesent.test.ts`, on the real server with modelled clients and the retail tables: seven cases (who was sent, who gives, whose pack
  has a ring, sent only afterwards), four of them red before; nobody is paid twice. That each of them finds a ring on Llaren Terano is read from
  the table (`questCarriers`), the test puts it into the pack. Not played in a browser.
- **Not this finding:** a friend who was away when the Oracle sent the leader, and is credited with 40 at Adusamsi's, goes straight on to the next errand,
  as the original has it for whoever nobody sent (OT3-3430).
- **Other quests:** the retail lines were read for two answers of one person at the same step, told apart by another quest. No other one shuts a line.
- **Ships with:** new tables (peer image). OT3-3419.
