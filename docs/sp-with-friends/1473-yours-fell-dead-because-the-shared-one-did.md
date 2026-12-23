# 1473: the one who walked with you fell dead because the one everybody shares had died

- **Where:** `server/src/phase/facts.ts` (`applyViewerFacts`, `ownCopy`).
- **What the player sees:** you have somebody of your own beside you: a pilgrim you bring home, somebody you fight, or one your quest has sent to another
  place. The one everybody shares, at home, is killed: a beast, a guard, a stranger's fight. The next time your page is told about the home cell (you walk back past it, or
  the connection returns) yours falls down dead on your screen. For the server and the simulator it lives.
- **Who:** anybody on an escort, in a private fight, or with somebody a quest moved. **Severity:** medium: the walk goes on for the server, but you see a body and cannot talk to it. Rare: the shared one must die within
  that time, and most deaths of such people are private ones.
- **Cause:** the state of a cell lists the shared dead. A player's own record (`forked`, `moved`) was laid over the rest of the state but not over that list. The page has one object
  for the shared one and yours.
- **Fix:** whoever has a living copy of their own is not told that death.
- **Proof:** `server/test/walkerdies1473.test.ts`: with the walker in the home cell, and brought back to it from the next one; both fail before. The stranger beside
  them still sees the body. Not played in a browser. Server rebuild only.
- **Checked on the way, no defect found in what escorts already hold** (by reading 28 findings and their tests, not run again except where the ticket says so): two players with the same person,
  a door, a border, a strider, a boat, a guild guide, Recall, a logout or a lost connection in the middle with and without a friend, a new simulator, a full
  cell, and whose arrival it is (findings 414, 496, 515, 683, 741, 745, 762, 766, 1360, 1600). Of 231 people and animals the three games have walk with a player, all that are placed in the world are given to each player as their own.
- **Ticket:** OT3-2949.
