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
  as the original has it for whoever nobody sent. See below (OT3-3430).
- **Other quests:** the retail lines were read for two answers of one person at the same step, told apart by another quest. No other one shuts a line.
- **Ships with:** new tables (peer image). OT3-3419.

## The friend who was away when the leader was sent (OT3-3430, decided by the maintainer on 24 December)

Behind `[rules] partyHoldSteps`, off by default, with the two steps of finding [1604](1604-lost-by-credit-alone.md): IC27_Oracle_A 40, 45 and 50 are not credited to a friend whose own IC27_Oracle is not begun. They play the errand in full.

Can they? Read on the game's lines, the server and the tables:
- **Lalatia sends them.** That line asks only for IC26_AmaNin at 50 or more. The line that skips the errand asks for IC27_Oracle_A at 40, and they stand at 10. The leader's later steps (thanked, sent to Urjorad) are not credited to somebody who has not begun
  those quests. The same beside the leader and alone: each one's own journal counts.
- **Adusamsi answers them,** with 40 or 45, once they have been sent and have a ring. In their own world they stand there. One hole was closed for this: the page may report that Adusamsi is gone before it reports the step, and the friend was taken for
  somebody about to get that step, so Adusamsi went for them too. Sent afterwards, they would have been stuck for good.
- **In the leader's world they are gone,** as with every party and every quest: the friend goes there without the leader, or leads. With `partyTarget = "story"` they stand there for the friend beside the leader too.
- **A ring:** whoever helped to kill Llaren Terano was given one of their own then; for whoever did not, Terano stands (finding 1849). The leader can also hand on the ring from Lalatia's thanks.
- **Not guarded, as in the original:** a friend who gives Adusamsi a ring before Lalatia has sent them hears the goodbye for whoever nobody sent, and misses the errand.
- **Not repaired by the switch:** a character whose IC27_Oracle_A is at 40 or more already without having been sent. Lalatia goes on to the next errand with them, as she does in the original; nothing puts their journal back.
- **Proof:** `oracleheld3430.test.ts` (retail files, real server), `heldsteps1604.test.ts`. Not played. **Needs:** peer image.
