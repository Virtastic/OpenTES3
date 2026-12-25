# 675: on a slow line, a running friend's jump threw their copy into the air

- **Where:** the server, `net/connection.ts` (`mergeLossy`) and `core/movement.ts` (`acceptPeerPose`); the sim peer,
  `scripts/mp/avatars.lua` (its own pose stream).
- **What:** you are on a slow or stalling connection and a friend beside you jumps while running: their copy shoots up at
  up to 4096 u/s (a jump is 300 to 800) until the next correction pulls it back.
- **Cause:** finding 577 put the take-off speed of a jump in the byte that is the walk ratio in every other pose. When a
  recipient is behind, the server folds two waiting frames into one and moves the jump bit of the older pose onto the
  newer one. It did not move that byte, so the newer pose's walk ratio, 1.5 at a run, was read as 3072 u/s. The use
  bit was carried the same way without the kind of the blow (finding 570), so the copy fell back to its default swing.
- **Who:** anyone whose line stalls beside a friend who runs and jumps. Not live yet (577 and 570 are new in this release).
  **Severity:** high: it would happen on every busy evening to the players with the worst lines.
- **Fix (OT3-2150):** a carried event brings what belongs to it: a jump its speed, a blow its kind (`withPoseEdges`). The
  peer's own stream (used with `[limits] clientAuthority = false`) does not know the speed and now says 0, so the copy
  jumps by its own skill there.
- **Proof:** `server/test/latestwins.test.ts` (two tests) and the Lua runner, "finding 675": failed before, pass now.
  Server rebuild; the peer half needs a peer rebuild. Not seen in a game.
