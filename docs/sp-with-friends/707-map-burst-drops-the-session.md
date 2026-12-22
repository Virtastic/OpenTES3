# 707: a much-travelled world map went out in one burst, and could drop the session at every login

- **Where:** `server/src/core/m7.ts` `mapTilesGet` (finding [723](723-world-map-blank-after-login.md)).
- **What:** the painted map a character gets back after a login is about 900 bytes a cell, in parts of 32 cells, and all
  parts were handed to the socket at once. The server holds back everybody's moves for a client with 256 KB unread
  (about 290 cells) and drops one with 1 MB unread (about 1,150 cells; retail has some 1,400 with land). The page asks for the
  map after every login, so the next one would have ended the same way.
- **Who:** characters who have seen most of the map, on a line that does not take 1 MB in a moment. Nobody on the first
  day of the release: the pictures are collected from then on. **Severity:** medium (grows with play).
- **Fix:** one part at a time; the next goes when no more than 64 KB wait on the line. 1,400 cells take about a second
  on a good line. A new request, or the end of the session, ends the one under way.
- **Proof:** `server/test/maptiles.test.ts` (failed first: 13 parts at once on a line that is behind). The drop itself was
  read from the limits (`maxBufferedBytesHard`), not seen on a real line. Needs a peer rebuild (server).
- **Ticket:** OT3-2214.
