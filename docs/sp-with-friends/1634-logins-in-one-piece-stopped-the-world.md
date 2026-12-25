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

  Round 3 was the machine. On 2026-12-23 the runs were repeated with the kernel's own count of how long the server's thread worked
  and how long it waited for a processor core (`schedstat`). In three rounds with 200 the longest stop was 1.1 s, and the server never
  worked longer than 0.49 s in one piece. In three rounds with 256 one stop of 4.9 s came up again: 0.12 s of work and 4.8 s of waiting for a
  core. The longest work in one piece was 0.97 s, once. How long the release server's thread waits for a core has not been measured.
- **Not changed:** how long the whole crowd takes. It is processor time, about 0.12 to 0.15 s a head here, most of it the repairs, which a
  character needs once.
- **Proof:** `server/test/loginturns1634.test.ts` (the turns, and that every way in takes one); the login, resume, line and
  takeover tests as before. Nobody was refused in any round.
