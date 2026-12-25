# 1031. The table of script classes was put together and encoded anew for everybody who joined

- **Where:** `server/src/core/quests.ts`, `sendScriptClasses` and `sendMemberWrites`.
- **Who is affected:** everybody online while many come back at once, after a restart or a deploy. Only with script classes on.
- **Severity:** medium with 200 players or more, nothing with a few.
- **Ticket:** OT3-2779.

## Cause

With script classes on, each page is told at its login which of 1,207 scripts run where: 30 KB, the same for everybody. The
server built and encoded it for each of them. Measured alone (busy laptop): 200 joins took 69 to 269 ms, 0.35 to 1.3 ms each.
After a restart they come within seconds, on top of everything else a login costs.

## Fix

Made and encoded once for a table, and again only when the table is another one. The same for the list of writes into other
cells (finding 130), which goes out with it.

## Proof

`server/test/classtable1031.test.ts`: after the first join 255 more encode nothing, and every page gets the same bytes; another
table is sent as such. On the old code 510 encodings. Server rebuild.
