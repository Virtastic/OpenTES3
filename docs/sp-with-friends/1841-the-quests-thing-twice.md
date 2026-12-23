# 1841: whoever did not search the body at once had the quest's thing twice

- **Where:** `server/src/core/worldstate.ts` (`offTheBody`, `openBody`), `server/src/server.ts` (quest loot, `give`).
- **What:** a quest's thing on a body is handed to every killer who has not picked it up after three minutes, so that nobody's quest is lost with the
  body. It went on lying on the body as well. Whoever searched it then had a second one: until the dead stands again for the others (one
  more minute), or for hours when he is no quest's enemy.
- **Why it matters:** the belts, rings and amulets of the Sanguine exist once, and each player may earn each one once
  (DECISIONS-V2, OT3-410). A second one can be sold.
- **How to reproduce:** kill Severa Magia, wait three minutes until the things are in the pack, open the body.
- **Who:** everybody, alone or with friends. **Severity:** low to medium.
- **Found by:** ten bots in one room (`server/test/roomoften1841.test.ts`): ten things, on Brerama Selas, Severa Magia, Durus Marius,
  Carecalmo, Ralos Othrenim and others, were there twice for each of the three who searched late.
- **Live:** the build of 2026-12-09 has it (read).
- **Fix:** what is handed over is taken off that killer's copy of the body, and a window they have open is told. When nobody has looked at the body
  yet, it is noted with the death and taken off when the first one opens it. The copies of the others stay as they are.
- **Beside it, and right:** ten open the same body in the same instant and grab everything twice over: each thing once for each, for all 50 carriers who attack on
  sight indoors; three at one chest that nobody has looked into, for 35 quest chests (three more are
  locked): once each; ten hands for one thing on a table, for 81 quest things: each their own;
  twenty times one coin that somebody dropped: one hand has it, always.
- **Proof:** `roomoften1841.test.ts` on the real server with the retail tables, and two cases in `bossbody1720.test.ts` (both fail on the code before).
  Not played in a browser. Server rebuild only.
- **Ticket:** OT3-2969.
