# 861. "The simulation is restarting" stayed up after another simulator had taken over

- **Where:** `server/src/net/connection.ts` (`SimReady`), `server/src/server.ts` (`simPeerPass`).
- **Who is affected:** nobody today. Only a world with several sim peers (cluster, regions, warm spare), which
  is off on the live world.
- **Severity:** medium once the cluster is on: every crash of one simulator does it to all of its players.
- **Ticket:** OT3-2105.

## Cause

When a peer goes, its players are told `SimReady {ready:false}`. The answer `true` was sent only when a peer
joined. After a failover a peer that is already there takes the cells; after a promotion a waiting spare is
given the dead one's name. Nobody joins, so nobody said it. A later walk into another cell did not help either:
it compared the answers for the old and the new cell, both `true` by then. The banner stayed until it was
dismissed, the client kept its rules for an outage, and the player's running effects were not sent again.

## Fix

The server remembers what each client was last told. Every pass tells those who were told "still" and whose
cell has a simulator again. A cell change compares with what was told.

## Proof

`server/test/cluster.test.ts` "finding 861": two fake peers, one dies, the other takes the cell. The player hears
false, then true, once each. Before: never true. Server only.
