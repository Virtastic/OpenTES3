# 2603: a rest on a dead line turned the calendar back and forward again

- **Where:** `openmw/files/data/scripts/mp/world.lua` (`MP_WorldTime`, `reset`), `outbox.lua`.
- **Seen:** not in a run; found by reading what a dropped line loses (OT3-3521).
- **What the player sees:** they rest while the line is already silent. After the reconnect their clock stands before the rest for a moment, then after it again.
- **Root cause:** the rest waits in the outbox and is sent again after the join. The join forgot that these hours were in flight and took the server's clock at once. The answer added them again.
- **Who:** everybody, alone too: whatever counts days (rent, a smith's work, a quest that waits for tomorrow) sees two new days for one. **Severity:** medium, rare.

## Fix

- At the first clock of a session the hours of every rest still in the outbox count as in flight, as they do in a running session (198, 199). The answers replace them one by one.
- What the server had already applied is not in the outbox any more by then: the Welcome says how far it has heard. It is in the offset, and is not counted twice.
- The sky stays with the world's hour when this page has heard before that the server keeps it so.
- An answer that never comes: dropped after 30 seconds, as in a session.

## Not covered

- A page that was loaded anew and has never rested before: the drawn sky shows the rested hour until the answer, as at every first rest.
- Hours that passed on the page while it knew that it was not connected.

## Proof

Lua runner, block "finding 2603". Not run, not played. Engine image (Lua).
