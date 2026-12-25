# 1039. The admission valve lets people in when the world is slowest

- **Where:** `judge` in `server/src/core/simadmit.ts`.
- **Who is affected:** everybody in a crowded world. The setting (`[simPeer] admitMinSimReal`) is on in the live config.
- **Severity:** high in that case; not seen live, where there were never enough players for it.
- **Ticket:** OT3-2939.

## What

The valve keeps logins into new areas out while the world runs under 0.8 or 0.9 of real time. It believes a reading only when
100 frames came in the last 30 s, so that a simulator that has just started is not judged by its loading. But a slow world has
few frames for the very reason that it is slow: under about 0.17 of real time there are never 100 in 30 s. The 100 spread-out
bots of November ran at 0.136, about 82 frames. From there on the valve had no reading, called the world well, and also
opened again if it had been shut. Only the number of held cells (72) could still say no.

## Fix

A reading also counts when its frames cover two thirds of the window (20 of 30 s). A simulator that has just started has not
covered that yet.

## Proof

`simadmit.test.ts`: the new test failed on the old rule at 82 frames and passes; the other 13 are as before.
`busyempty.test.ts` (an empty world is never busy) passes. Found by reading; no run with a real simulator.

Server only.
