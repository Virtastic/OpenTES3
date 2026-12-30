# 3858: a tracker killed as the page closed was not counted, and the hunt never ended

- **Where:** `server/src/core/content-table.ts` (`setScriptClasses`), `server/src/server.ts` (`near`).
- **What the player sees:** in Bloodmoon's main quest as a werewolf (BM_BearHunt2, the ten Skaal trackers) no tracker comes any more, and the quest stands still for good.
- **Who:** a werewolf whose page closes while a tracker stands, or in the seconds between a kill and its count. **Severity:** high (main quest).
- **How it was found:** s2204 (28 December), two reloads right after a kill: `trackersdead 2`, `trackercount 3`, and nobody left. With the count at 3 the game places no more.
- **Cause:** findings [636](636-counted-hunters-gone-after-relog.md), 890 and [1555](1555-the-hunter-nobody-counted.md) keep a counted enemy for its hunter. Counted is one whose death a
  character's own script notes in a global that is not the world's. The game's files also hold `weretracker2Script`, a leftover twin of the trackers' script that nothing runs. It writes the
  same `trackercount` and `trackersdead`, so the server took both for the world's, and no tracker was a counted one. The hunters of BM_Ceremony2 have no such twin: there it worked.
- **Fix:** a script that nothing runs makes no global the world's. In the retail game this also gives `dbattack`, `plaguestage`, `pcrace`, `rent_ravenrock` and `werewolfclawmult` to each
  character: of the scripts that run, only their own write them.
- **And:** the third of the first three trackers fell beyond a cell's border, and its unread death was to be shown again only to somebody in that very cell. The hunt lies on the border. Outdoors
  it is now shown to whoever is within 5000 units of the place.
- **Already stuck:** a character of the live build gets the recount of [2125](2125-hunters-that-were-taken-away-are-waited-for.md) at their first login; for any later one see 1555.
- **Proof:** `server/test/trackers3858.test.ts`, on the real server. s2204 has to pass on the final build (not played there yet). Server only.
- **Ticket:** OT3-3857.
