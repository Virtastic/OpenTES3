# 615. A companion stopped at the border between two sim peers, and a handed-over patch lost its fights

- **Where:** `server/src/core/worldstate.ts` (`handOffActor`, the authority `grant`).
- **Who is affected:** nobody today. Only a world with several sim peers (`[simPeer.cluster]` or
  `[[simPeer.regions]]`), which is off on the live world. It had to be fixed before that is switched on.
- **Severity:** high once the cluster is on (every escort quest that crosses a border).
- **Ticket:** OT3-2029.

## Cause

1. **The companion.** "This NPC follows me" goes to the peers that hear the companion's cell when it is
   said, and is repeated only to a peer that is *granted* a cell. The next peer already holds the cells
   along the border, so nothing told it: its copy of the companion took over with no one to follow.
2. **The fight.** When a patch of the map moves to another peer, the new one gets each actor's place,
   bars and script state. Who was attacking whom lived in the old engine only, so a provoked creature
   or a guard stood down mid-fight.

## Fix

A border hand-off names whom the actor follows (or escorts, with the destination), as it already named
whom it fights. A grant between peers repeats the running fights of the actors in the snapshot, right
after the follow claims. The second is skipped when the world has one peer, so a restarted single peer
behaves as before.

## Proof

- `server/test/regionhandoff.test.ts`: a companion recruited five cells from the border walks across;
  the new peer is told once whom it follows.
- `server/test/cluster.test.ts`: a patch with two creatures is handed over, one fighting and one calmed;
  the new peer is told of the running fight only.
- Both fail on the code before. **Fake peers:** no real engine has run this yet.

Server only: no engine or peer rebake.
