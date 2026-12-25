# 1029. With many players, the reason a page died was the line that got dropped

- **Where:** `server/src/net/http.ts`, `/clientlog`: what the browsers report for the server's log.
- **Who is affected:** whoever looks for the cause of a player's crash after a full evening. Players see nothing.
- **Severity:** medium with 50 players or more.
- **Ticket:** OT3-2575.

## Cause

The address is open to anybody, so there is a limit in bytes: 4 KiB/s for each address and 64 KiB/s for all. It was first
come, first served, whatever the line said. In the live log since 2026-12-09 about 60 % of the bytes were counters of the WebGPU
renderer, and a page sent 1.4 KB/s. By that the shared limit is reached at 45 to 50 players, and at about 125 with
the release engine, which prints less (OT3-1841). From there on errors were dropped like everything else.

A second fault: an address could post once a second. A page posts every 5 s and does not repeat a refused batch, so more
than five friends in one house lost whole batches.

## Fix

- Errors and warnings have room of their own: as much again for each address, and 64 KiB/s for all. When that is used up,
  they take what the rest left. The level is still judged by the server, never by the page.
- The renderer's counters are kept three times for each page and then once a minute. A counter line that speaks of an error
  or a warning is always kept. `opentes3_client_log_thinned_total` counts what was left out.
- 96 KiB/s for all other lines, enough for about 256 players (estimate).
- Four posts a second for each address.

The 5 s telemetry line stays as it is: `deploy/mp-health.py` counts each one as 5 s of play. All metrics read the lines before
any limit, as before.

Not changed: a page keeps at most 400 lines between two posts, and the newest are dropped when it is full, errors too.

## Proof

`server/test/clientlog1029.test.ts`: five tests, all failed on the old code. 200 pages fill the room and an error of each is
still logged.

Server rebuild.
