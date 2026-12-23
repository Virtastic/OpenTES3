# 2289: A friend you had seen die fell down dead once more when they came back, and stood up again up to three seconds later

- **Where:** `server/src/net/connection.ts` (`handleCellChange`, `sendVisibleOccupants`), `server/src/core/playerstate.ts` (`sendBars`, new), `global.lua` (`spawnPuppet`, `pushStatsToPuppet`).
- **What:** the bars of a player go to those in view. Whoever comes into view was handed looks, gear and effects, not the bars. The client builds the copy
  with the bars it heard last: health 0, of a friend it had seen die. The copy died on arrival and was raised by the simulator's next report, which comes every 3 s
  from somebody who is not being hurt. The other way round, a friend who had died out of your sight stood upright until that report.
- **Reproduce:** a friend dies beside you, wakes in the temple, and walks back to you.
- **Who:** every party after a death. **Severity:** medium (looks: a death that did not happen).
- **Live:** yes, 8093645c has it.
- **Fix:** the bars as the server has them, sent before the cell change that builds the copy. A 0 only of somebody the simulator's last report says is dead.
- **Proof:** `server/test/seenagain2288.test.ts`, three of its five tests (real server): red before, green after. The fall on the screen is by reading.
- **Needs:** server rebuild only. **Ticket:** OT3-3324.
