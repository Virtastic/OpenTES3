# 2152. Whoever came back to a character in a quiet place on a full evening waited without an end, and the log did not name them

- **Where:** `server/src/core/simadmit.ts`, its call in `server/src/server.ts`, `/live` in `core/admin.ts`, `core/minuteline.ts`, `deploy/ops/night-watch.sh`.
- **Who is affected:** anybody whose character stands where nobody else is, on an evening on which people are in many places.
- **Severity:** high on a full evening (they cannot play that character at all), nothing below it. Not seen live: never more than two players at a time.
- **Ticket:** OT3-3269.

## What

The simulator takes 72 cells. When they are taken, or the world runs under 0.9 of real time, a login into a place that nobody holds is refused. The page
says "you will be let in automatically in a moment" and dials again every 4 to 8 seconds. Three rules together make that wait endless:

- nobody inside is ever sent away;
- everybody inside may walk on into a new place, and a new character always comes in;
- the valve opens again only under 65 cells.

One player alone outdoors is nine cells, so eight lonely places fill it. docs/CAPACITY-2026-11-16.md expects 390 to 480 cells for 200 people who spread out.
So it can stay shut for the whole evening. Somebody who logged out in the wilds, or whose line was dead for more than five minutes there, waits all that time,
while a stranger with a new character walks in and opens the next area. Nothing is lost, but there is no way in by themselves except with another character.

The log had one line a minute for all of them, without a name or a number.

## Fix

- **The log names them:** `sim.valve_waits` once for each wait (name, place, why), `sim.valve_in` with the seconds waited. `sim.busy_refused` says how many wait
  and the longest wait; so does the minute line, and `night-watch.sh` says "look again" from 15 minutes on.
- **`/live`** lists who waits, where and how long.
- **A way in without a restart:** `/live admitCells <n>` moves the limit of 72. `/live admitMaxWaitMin <min>` ends the wait: whoever has waited that long comes
  in although the simulator is busy, the longest wait first and one every 30 s.
- The same as a setting, `[simPeer] admitMaxWaitMin`. **Off (0) by default: that one is the maintainer's**, because each area let in makes the world a little slower
  for all. Proposed: 15.

## What stays

With the setting off they still wait for as long as it takes. The words on the page still say "in a moment".

## Proof

`valvewait2152.test.ts`: one wait over many dials, the longest first, one every 30 s, a closed page holds nobody up, the minute line; on the wire with a
stand-in simulator at its budget: two dials, one line with the name, and with the setting the third dial is in while it is still busy.
`staff-drill.test.ts` for `/live`, `nightwatch1817.test.ts` for the script. Not played.

Server only.
