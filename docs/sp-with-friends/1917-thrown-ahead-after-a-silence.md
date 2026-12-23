# 1917: An NPC walked past the place where it stopped, and after a silence of the line it was thrown ahead and fetched back

- **Where:** `openmw/files/data/scripts/mp/interp.lua` (`sample`, `sampleXYZ`: the place past the newest pose).
- **What:** when the newest pose is behind the time that is drawn, the copy is carried on for up to 90 ms at the pace of the last step: its way over its time. That time was taken from our own clock, where two poses can lie closer
  than they were made. After a silence, or when one comes with less delay than the last, they are laid 1 ms apart. The way of 50 ms was then counted as if walked in 1 ms, and the copy ran for a place far ahead.
- **Seen as:** at 15 frames a second a few units too far at every stop, then back. Over a line of 250 ms each way that loses 3 % of its packets, a jump of up to 313 u, about once in three to eight minutes for each NPC that walks.
- **Reproduce (model):** `slowfriends.lua`, the simulator's stream of an NPC over the three lines, four runs of two minutes each.
- **Who:** everybody who looks at walking NPCs; most of all slow computers and bad lines. **Severity:** medium (looks only).
- **Live:** the sums are the same in the build that is live (8093645c), by reading; how it looks there was not measured.
- **Fix:** the pace is counted over no less than the mean gap of the stream.

| NPC | line | page | way walked back a minute | teleports a minute | off by at worst (p95) |
|---|---|---|---|---|---|
| walks | good | 15 frames | 42 u, now 16 | 0 | 32 u, now 34 |
| runs | good | 15 frames | 142 u, now 91 | 0 | 69 u, now 74 |
| walks | 250 ms there and back, 3 % lost | 15 frames | 81 u, now 53 | 0 | 78 u, now 83 |
| walks | 250 ms each way, 3 % lost | 60 frames | 31 u, now 0 | 0.12, now 0 | 108 u, 108 u |
| round corners | 250 ms each way, 3 % lost | 60 frames | 0 | 0.25 to 0.38, now 0 | 110 u, 110 u |

- **The price:** a copy is 1 to 5 u further behind while it walks, up to 11 u at a run over a bad line. Friends' copies change little (their poses carry no time of their own): 0 to 4 u less far back on a good line.
- **Proof:** Lua runner, `slowfriends.lua`, the checks "1917" (all five failed before). The checks of findings 1405, 1406, 1407 and 1754 pass. Not seen in a running game.
- **Needs:** engine rebuild (client Lua). **Ticket:** OT3-3064.
