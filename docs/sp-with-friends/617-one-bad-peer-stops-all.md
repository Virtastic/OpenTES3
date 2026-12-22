# 617. One sim peer that cannot start stopped every healthy one

- **Where:** `server/src/core/simpeer.ts`, `crashed()`.
- **Who is affected:** nobody today. Only a world with more than one sim peer (cluster slots, regions, a
  spare). The live world runs one peer and no spare.
- **Severity:** high once the cluster is on.
- **Ticket:** OT3-2062.

## Cause

A peer that dies five times in a row while starting is a crash loop, and the supervisor then turned itself
off: it stopped every peer and tried one at a time until one came up. That is right when there is one peer.
With several, one slot that could not start (or a spare that nobody was using) froze the whole world.

## Fix

While another peer is up, the one in the loop is held back alone: it waits out the longest backoff (5
minutes) and is tried again, and its cells go to the other slots as after any crash. With no healthy peer
left, the slow recovery takes over as before. A peer refused for wrong content or a wrong engine still
turns the supervisor off, since every other peer would be refused for the same reason.

## Proof

`server/test/simpeer.test.ts`: two peers, one dies seven times while starting. The healthy one is never told
to stop, the other waits 5 minutes between tries, and when the healthy one goes too the slow recovery starts.
It fails on the code before, at the fifth crash. Fake processes: no real engine has run this.

Server only: no engine or peer rebake.
