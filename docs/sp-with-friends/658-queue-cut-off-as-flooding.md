# 658: A player waiting in the queue of a busy world was cut off for "too many auth attempts"

- **Where:** `server/src/net/connection.ts` (`refuseEnterBusy`, `refundQueued`), `server/src/net/ratelimit.ts`,
  `openmw/files/data/scripts/mp/net.lua` (`scheduleReconnect`).
- **What happened (live, 2026-12-11, once):** the world was busy and told a player "You are in the queue
  and will be let in automatically in a moment". The client logged in again every 1.2 seconds, because the
  welcome that comes before the refusal forgets the backoff. After six refusals the login limit answered
  RATE three times in a row. RATE is final on the client: a message about flooding, and no more tries.
- **Who is affected:** anyone who has to wait, sooner when several people share one address.
- **Severity:** high for the person it happens to. Finding 310 moved resumes to a budget of 60 a minute, but
  is not live yet, and at this pace one player nearly fills it and two behind one address pass it.
- **Fix:** the server gives the attempt back when it sends a valid session to the queue, so waiting costs
  nothing and guessing still does. The client waits 4 to 8 seconds between tries in the queue.
- **Proof:** `server/test/queuebudget.test.ts` (70 redials; the 61st was cut off before the fix) and two checks
  in the Lua runner (the first failed on the old client).
- **Needs:** a server rebuild for the limit, an engine rebake for the slower redial; each works alone. OT3-2022.
