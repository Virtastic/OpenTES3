# 1007: a friend working for Carnius killed Aenar and Hidar beside you, and your quest for Falco stopped at 40

- **Where:** `server/tools/scan-quests.mjs` (`askedAlive`; table `story-talk.json`), read by `storyGoesOnWith` in
  `server/src/core/content-table.ts`.
- **What:** Graring takes the stalhrim (CO_8 40 to 50) only while Aenar and Hidar live. Carnius's man has all three killed (CO_8a 20). Finding
  1005 left such people to a friend who had **not begun** the quest. In the middle of it their deaths were shared, and nothing else in
  the game leads from 40 to 50.
- **How to reproduce:** two friends in a party, one on CO_8 (10 to 40), one on CO_8a 10. The second kills the three Nords, the first strikes
  no blow. Then the first brings Graring the stalhrim.
- **Who:** a party whose members work for opposite sides, where one strikes no blow. Two on the same quest share the kill as before.
- **Alone, as in the original:** who kills Aenar or Hidar themselves on Falco's side is stuck at 40. Falco's 60 asks for 50, Graring's 50
  asks for both alive, and no other line leads on. That stays so.
- **Severity:** high: Falco's side of Raven Rock ends there for that friend.
- **Fix:** the table names such people also for the stages up to that later line. The death does not become a fact of the friend's
  world. They see the men fall, and find them standing at their post again once they have left the place and come back.
- **The same shape elsewhere:** Itermerel and Tashpi Ashibael, whom a guild job can have killed, for Trebonius and his spy (MG_SpyCatch 80), and
  Dilborn within his own quest. Eleven people got a new row. Over all kills of one quest against all stages of another at which the victim is still
  needed (Raven Rock, the Houses, the guilds, the Tong: 1300 cases) none is lost now.
- **Proof:** `questaudit-sides.test.ts` "finding 1007" (failed first, at CO_8 10). Found by `careerdrops.test.ts` (Raven Rock on both sides)
  once the plans had Carnius's man kill all three. Not seen on a real peer yet.
- **Ships with:** a peer image build (tables). No engine rebake. The table schema is unchanged and characters carry nothing of it. OT3-2692.
