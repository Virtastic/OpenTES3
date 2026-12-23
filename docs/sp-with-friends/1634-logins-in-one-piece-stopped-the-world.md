# 1634: when everybody signs in again at once, the logins ran in one piece and the world stood still for whoever was inside

- **Where:** `server/src/net/connection.ts` (every way in: ticket, password, resume token).
- **What:** a login is up to a tenth of a second of work without a pause: the character is read, judged by the repairs, put right,
  sent. All logins that had arrived ran one behind the other before the server read or sent anything else.
- **Who:** everybody inside, in the minute after a restart. **Severity:** high for that minute. The live version has it.
- **Fix (OT3-2858, server rebuild):** one login per pass of the loop, in the order they came (`server/src/core/loginturns.ts`). Between two
  of them everybody else is served. The simulator's own login does not wait. Whoever has gone in the meantime keeps their ticket.
- **Measured:** 200 made-up characters with long games (100 KB each, every one in need of a repair) at once, against the real
  server with the retail tables, on a laptop that was busy with other work. Before and now, run in turns:

| | longest stop, before | longest stop, now | the last one is in, before | now |
|---|---|---|---|---|
| round 1 | 2.3 s | 0.6 s | 26 s | 21 s |
| round 2 | 2.6 s | 0.4 s | 17 s | 16 s |
| round 3 | 4.1 s | **6.6 s** | 34 s | 45 s |

  Round 3 does not fit. A further run with a profile had stops of up to 1.4 s; the longest one it could look into (0.9 s) was the machine and
  not the server, which got 0.2 s of processor time in it. That this explains round 3 too is likely, not shown.
- **Not changed:** how long the whole crowd takes. It is processor time, about 0.12 to 0.15 s a head here, most of it the repairs, which a
  character needs once.
- **Proof:** `server/test/loginturns1634.test.ts` (the turns, and that every way in takes one); the login, resume, line and
  takeover tests as before. Nobody was refused in any round.
