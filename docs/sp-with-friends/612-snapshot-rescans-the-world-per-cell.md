# 612. Every 5 seconds the sim peer rescanned every actor once per held cell, all in one frame

- **Where:** `openmw/files/data/scripts/mp/actors.lua` `snapshotCell`, `MP_SimFreeze`, `actors.tick`.
- **Who is affected:** everyone online once players are in many places. Every NPC and creature in the
  whole world stops for a moment every 5 seconds, then jumps on; fights stutter with it.
- **Severity:** high from about 30 players spread out; not visible with a few players.
- **Ticket:** OT3-1946.

## Cause

The peer sends each held cell's actors to the server every 5 seconds (that record is what a restarted
peer starts from). `snapshotCell` looked its actors up with `cellActors(cellKey)`, and that function
scans **every** active actor of the peer to sort them by cell. Called once per held cell in one
frame, the work is cells times actors: 162 cells and 499 actors at the spread30 load of
docs/CAPACITY-2026-11-16.md. `MP_SimFreeze` (a clean stop, a cluster hand-over) did the same.

## Fix

The tick already sorts the actors by cell once, for the pose stream. The snapshots use that list, and
they go out over a few frames (8 cells a frame, more with over 320 cells, always within 2 seconds)
instead of all in one. Each cell is still sent every 5 seconds with the same content. `MP_SimFreeze`
still answers for all its cells at once, from one scan.

## Proof

- `wasm-build/lua-tests/peerstream.lua` (Lua runner): 60 cells with an actor each. Before: 3,660
  looks at 60 actors in the snapshot frame, 60 snapshots in one frame. After: 60 looks, 8 snapshots,
  every cell still sent every 5 s with its own actors; SimFreeze 60 cells from 60 looks.
- Host benchmark (the real `actors.lua` under LuaJIT with stand-in bindings, 162 cells, 500 actors,
  loaded laptop): the worst frame went from 403 ms to 39 ms.
- **Not measured:** the real peer. The next soak should show it in `[mp] frame` spikes and in the
  gaps between pose batches.

Needs a peer rebuild, and an engine rebake because the browser bakes the same scripts.
