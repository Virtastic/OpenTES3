# 1951. In a full world players who are playing are dropped as if they were gone

- **Where:** the keepalive in `server/src/net/ws.ts`.
- **Who is affected:** everybody on a server so full that its answers come late. Not seen live: in nine days there were never more than two players at a time, and no line was dropped this way.
- **Severity:** high in a full world.
- **Ticket:** OT3-3018.

## What

The server pings every line each 5 s and drops one that has not answered for 50 s. The ping does not overtake anything: `ws` keeps
the order of control frames too, so it waits behind every message to that player that is still to be compressed (finding 1950).
In a full world that wait grew past the limit. The player was walking and talking all the time, and the server dropped them for
a pong it had not given them the chance to send.

Measured with the bench (256 bots in Seyda Neen, Balmora and Vivec, a stand-in for the simulator, script classes on, counted from
60 s after the last login; laptop at load 46): the server dropped 366 lines this way in 48 s, and at the count 118 of the 256
bots had no line. An earlier run of the same kind had lost 104 without a log; this is very likely the same.

## Fix

Any message from the player counts as a sign of life, not only the pong. The limit stays at 50 s.

What stays: a Chromium page that is stuck for more than 50 s while data keeps coming does not pong (73 s without one, one run;
Firefox went on ponging) and says nothing, so it is dropped as before. It comes back in the same place.

## Proof

`keepalive-anyword.test.ts`: somebody who talks and never pongs is dropped on the old code and stays on the new; somebody who
says nothing is dropped on both. `pongnonce.test.ts` passes. In the one bench run with this fix and the mend of 1950 together no
line was dropped by the keepalive, but that run was throttled for memory and is no measurement.

Server only.
