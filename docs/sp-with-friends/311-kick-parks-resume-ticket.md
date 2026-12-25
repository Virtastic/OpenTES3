# 311: a kicked session parked a resume ticket and held its trade (OT3-1754)

- **Where:** `server/src/net/connection.ts` `cleanup` (`resumable`).
- **What:** a server `KICKED` disconnect (the AFK timeout `[limits] afkKickMin`, `/kick`, an
  account erased from the dashboard, the peer-crash quarantine) was treated like a dropped socket:
  a resume ticket was parked and the player's open trade was suspended for the away grace.
- **Reproduce:** two friends trading; one is kicked for idling (or by a moderator). The other's
  trade window stays open and frozen for the grace instead of closing; the kicked page never
  resumes, because `net.lua` treats `KICKED` as terminal.
- **Who:** the trading partner of a kicked player; an erased account (its resume token stayed a
  live credential for `resumeWindowSec` while the erasure ran).
- **Severity:** medium.
- **Root cause:** `resumable` checked only `inWorld`, a deliberate exit and a ban, not why the
  server closed the socket. Only `offlineChar` revoked the ticket afterwards by hand.
- **Fix:** `resumable` is false when `serverCloseCode === 'KICKED'`; the trade then ends `left`
  at once and no ticket is parked.
- **Proof:** `server/test/leaving.test.ts` "finding 311: a KICKED session parks no resume ticket"
  (failed before the fix); `tradeaway.test.ts` source check follows. Server only: peer image
  (gateway) rebuild, no engine rebake.
