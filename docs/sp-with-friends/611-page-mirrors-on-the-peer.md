# 611. The sim peer built the page's mirrors twice a second, for a page it does not have

- **Where:** `openmw/files/data/scripts/mp/actors.lua` (`actors.tick`), `objects.lua`
  (`objects.mirror`), `global.lua` (`mirrorDoor`).
- **Who is affected:** everyone, as part of finding 610's load; the cost also grew with the age of the
  world.
- **Severity:** medium. A hitch every half second, not a wrong result.
- **Ticket:** OT3-1940.

## Cause

`mp.set` puts a value on `window.omw.state` for the page's telemetry and for test scenarios. In a
native build it does nothing. The callers still did all the work on the peer, every 0.5 s: three scans
of every active actor and their JSON, the JSON of every net object and of every container the world
had ever opened (a list that only grows until a restart), and a search through the doors of the nine
cells round the parked body.

## Fix

The three callers return early on the peer. What shares the block and is real work there stays: old
puppet rows and name requests are still pruned, and the world's kill counts are still re-asserted.
A browser mirrors exactly as before.

## Proof

`wasm-build/lua-tests/peerstream.lua`: a browser still sets `actorCensus`, `actorProbe`, `netObjects`
and `containerItems`; the peer sets nothing (it set eleven keys twice a second before). The time saved
on a real peer is not measured.

Needs a peer rebuild, and an engine rebake because the browser bakes the same scripts.
