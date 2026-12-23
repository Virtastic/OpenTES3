# 1878: a simulator that starts again was sent every character twice

- **Where:** `server/src/server.ts` (`peerOfRegion`), `server/src/core/playerstate.ts` (`pushAvatarsToPeer`), `server/src/net/connection.ts` (`handleReady`).
- **What:** at its login the simulator gets the sheet, pack and spells of everybody in the world. In the same turn the server noticed that
  another simulator than before was in charge, and sent all of them once more, a step meant for one that had stood by.
- **Who:** the whole world for a moment, at every start of the simulator into a full world. **Severity:** medium: half of what waits
  unread there (finding 1877), and the server's loop is held longer.
- **Fix (OT3-3136):** one that takes over in the turn of its own login has them already. One that stood by still gets them when it takes over.
- **Measured** with 256 bots, on a busy machine: 710 sheets became 272 in the ten seconds after the login, 17.7 MiB became 11.0 MiB, the login held the loop
  1.1 s instead of 2.3 s (the time is rough).
- **Proof:** `server/test/sheetsonce1878.test.ts` (two of each before, one now; and the one that stood by gets them). Server rebuild only. No real simulator.
