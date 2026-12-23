# 2137: on a slow line the page asked for the same piece of 2 MB over and over

- **Where:** `play/streamfs.js` (`prefetchFiles`, `may`). **Ticket:** OT3-3278.
- **Who:** players on a slow line (the test has 2 Mbit/s) who enter a place while the exact bytes of another list are still under way (what lies behind a door near by). **Severity:** medium.
- **What the player sees:** nothing by itself; found by reading. Each request that is begun and thrown away costs the server and the line something, and a proxy may count them.
- **Cause:** by the rule of [2074](2074-a-house-entered-before-its-files.md) a piece that is only fetched ahead stops while exact bytes are under way. On a line with no room for a second
  fetch, a piece of the place being entered was still let begin when no read of the game waited. It stopped at once, and began again at once: 194 requests for one piece in the test.
- **Fix:** without room for both, such a piece begins only when neither the game nor exact bytes are on the line. With room, nothing changes.
- **Proof:** `server/test/door2074.test.ts` "2137" (a simulated line): 194 requests for one piece before, at most 3 now. Not run in a browser, not played.
- **Needs:** the page only. New with 2074: the live build of 9 December does not have it.
