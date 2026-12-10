# 310: session resume spent the per-IP password budget (OT3-1745)

- **Where:** `server/src/net/connection.ts` `handleResume`.
- **What:** every `SessionResume` charged `loginLimiter` (`[limits] loginPerMinPerIp`, 5 a minute),
  the budget meant for password guessing. Ticket sign-ins were moved to their own budget earlier;
  resume was missed.
- **Reproduce:** six friends behind one public address (a household, a LAN party) when the server
  restarts: every client redials with its parked resume token at once. The sixth gets `RATE`.
  One player whose wifi drops six times in a minute gets the same.
- **Who:** friends playing from one address; flaky connections.
- **Severity:** high. `net.lua` treats `RATE` as terminal: a modal, no fallback to the login
  ticket, the player has to reload the page.
- **Root cause:** a resume token is 128 server-minted random bits, like a login ticket, and is
  not a guessable secret, but it shared the password bucket.
- **Fix:** resume draws on `ticketLimiter` (60 a minute per address). Passwords keep 5.
- **Proof:** `server/test/ratelimit.test.ts` "resumes from one address share the ticket budget"
  (before the fix the 6th to 8th resume came back `RATE`). Server only: a peer image (gateway)
  rebuild, no engine rebake.
