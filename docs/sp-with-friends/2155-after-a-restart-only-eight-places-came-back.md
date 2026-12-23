# 2155. After a restart of the server on a full evening only the first eight places came back

- **Where:** `ctx.simAdmit` in `server/src/server.ts`.
- **Who is affected:** everybody who was inside when the server stopped and stood where nobody else does.
- **Severity:** high on an evening with a restart (a changed config line, a crash, the release itself) and players in many places. Not seen live: never more
  than two players at a time.
- **Ticket:** OT3-3279. Same valve as finding 2152.

## What

Nobody inside is sent away for lack of room, and whoever drops out finds their cell still held for five minutes and comes back at once. A restart breaks both:
nothing is held, everybody comes in anew, and after about 72 cells the valve shuts. From then on it is finding 2152: a wait without an end.

How many that is, from a model (a third in three or six towns, the others in groups of one to three at random places outdoors, up to half of the groups indoors;
all come back at once; not played):

| inside before the restart | back in |
|---|---|
| 30 | 17 to 28 |
| 60 | 29 to 42 |
| 100 | 44 to 56 |
| 256 | 103 to 115 |

docs/RELEASE-2026-12-25.md says of the players in a restart that "they are back in".

## Fix

The server already knows who was inside when it stopped, after a crash too (findings 1562 and 1564). For fifteen minutes after the start those come in past the
valve. Whoever was only waiting at the valve when the server stopped is not among them (their ticket carries `seatUntil` 0; found by the second reader). The world then carries what it carried before the restart. Everybody else is judged as before. The log says `sim.valve_back` for each one the valve would have held.

The live build 8093645c does not write that 0, so on the one restart from it to the release those who wait at the valve count as inside.
After a crash those who had not touched a key for a while are not on that list; they wait like anybody else.

## Proof

`valverestart2155.test.ts`: a real server with a budget of one area, two players in two places, stopped and started again on the same data: both are back in, and
somebody new who goes to a third place still waits. Without the fix the second one is refused. Two more tests: whoever was only waiting before an orderly stop, or before a stop that
left no list, waits after it. Not played.

Server only.
