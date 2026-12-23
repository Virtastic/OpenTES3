# 1036. Every 1.5 seconds all characters who had moved on were written in one go, and nobody moved meanwhile

- **Where:** `server/src/persist/playerstore.ts`, the write 1.5 s after a change.
- **Who is affected:** everybody online with 100 players or more on quests: a hitch in everybody's movement.
- **Severity:** medium with 200 players.
- **Ticket:** OT3-2856.

## Cause

Quest progress is written 1.5 s after it was made, together with whatever else changed by then. With 200 players on quests that is
more than a hundred characters, all put together and written without a pause. On the Node bench (200 bots, a talk every 12 s each, busy
laptop) the server stood still for 100 to 200 ms at a time. The big write every 45 s has been done in parts since OT3-278; this one was not.

## Fix

At most 16 characters or 15 ms of work, then everybody else has a turn. A character is written whole as before, and what must land
together (a trade, a payment) goes another way and still does.

## Proof

`server/test/questcrowd1035.test.ts`: 200 characters are written in parts of at most 16 with a turn of the server between any two, and all
are there after a restart. On the old code all 200 at once.

Measured before the fix only (the same bench as finding 1035): single writes of 150 to 200 ms. After it: not measured yet in a crowd.

Server rebuild.
