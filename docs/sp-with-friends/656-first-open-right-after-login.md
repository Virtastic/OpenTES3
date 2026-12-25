# 656: Right after a login, a container's first contents were taken from the client

- **Where:** `server/src/core/worldstate.ts` (`containerOpen`, `askSeed`, `awaitSeedHolder`).
- **What:** a joining player's cell gets its simulator 2 to 4 seconds after they arrive (the wait in
  `server.ts`, `JOIN_SETTLE_MS`, then the next pass). Until then nobody holds the cell, and a first open was
  decided by the opener's own list, for any object, even one that does not exist.
- **Who is affected:** the economy, as in 655. For honest players: a chest opened in those seconds got
  the loot of their own engine's roll instead of the simulator's, for everyone.
- **Severity:** medium. **How to reproduce:** log in beside an unopened chest and open it at once.
- **Fix:** such an open waits, and the simulator is asked as soon as it holds the cell (looked for every
  250 ms, 10 seconds at most; then the rules of the timeout apply). The two character creation rooms are
  never simulated: there the opener still decides, but only for a container the files put in that room.
- **What a player notices:** a chest nobody has opened yet, opened within seconds of a login, shows its
  contents a moment later.
- **Not covered:** the very first open of a real container in a creation room is still the opener's word.
- **Proof:** `server/test/seednotcontainer.test.ts` (the login test failed before the fix; it runs the real
  anchor pass with a stand-in peer). All 41 test files that open containers or run that pass are green.
- **The same gap for moves (OT3-2034):** only the simulator's scripts move what the game files placed
  (OT3-509), but in those seconds a player's move of a crate or a door was stored and shown to everyone. No
  shipped client sends one. It is refused now; `server/test/earlymove.test.ts` failed before the fix.
- **Needs:** server rebuild only. OT3-2002, OT3-2034.
