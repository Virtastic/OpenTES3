# 1324: While a new place was being built, every walker without a plan read the whole queue of tiles

- **Where:** `openmw/components/detournavigator/asyncnavmeshupdater.cpp` (`hasPendingTiles`).
- **What:** a walker that has no navmesh yet asks whether the tiles on its way are still being built. The answer came from looking at
  every queued tile of every body size, holding the lock the tile builders need. Finding 1750 doubles the tiles and asks more often:
  each plan straight on, and each look at whether to plan again (four times a second for each fighter, follower or escort).
- **Cost:** on the host 5.6 ms a look with 15 body sizes of 2,048 queued tiles, 0.03 ms with one. After: 0.002 ms. Fifteen sizes is a
  guess at a busy simulator (every kind of creature in a held room counts), not a count.
- **Who:** the simulator just after a start, a teleport or a crowd arriving; a browser in single player less. **Severity:** medium.
- **Live:** the build that is live (8093645c) was not checked for how often it asks.
- **How it was found:** review of finding 1750, by reading; then measured on the host.
- **Fix:** the queue is sorted, so the look jumps to the place asked about (`tilelookup.hpp`).
- **Proof:** `server/test/navreview.test.ts`: the same answers as a full look in 4,000 random cases, and under 100 comparisons for 30,720 tiles.
  Syntax gate (clang with the flag of `link-openmw.sh` for a Boost header; without it the untouched file fails too). Not run in an engine.
- **Needs:** peer rebuild; the engine takes it too. **Ticket:** OT3-2891.
