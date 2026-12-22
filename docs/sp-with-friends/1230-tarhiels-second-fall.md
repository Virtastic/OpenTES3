# 1230: Tarhiel's second fall was seen by nobody

- **Where:** `server/src/core/skyfall.ts` (new), `worldstate.ts` `setSharedEnabled`, the hook and the 2 s pass in `server.ts`.
- **What:** he stands on an unseen platform in the sky. Morrowind's `fallingScript` takes it away two seconds after somebody
  comes within 2,000 units of his journal, once in a game. In the shared world he comes back for the next player (72 hours of
  game time, about 2.4 real hours, sooner where many players pass), and the platform did not. From the second time on he dropped as soon as the simulator had
  him, some 7,000 units from anybody.
- **Who:** every new player after the first. Live, nine days: 5 falls. **Severity:** low (body, journal and scrolls are there).
- **Fix:** the server puts the platform back when it forgets his death, and takes it away again two seconds after somebody is
  within 2,000 units of the journal. The first fall in a world stays the script's.
- **Left as it is:** one fall per respawn, not one per player. Who comes in between finds the body, with a journal and three scrolls of their own.
  Making his a story death would shorten that, but whoever saw him fall would lose the body after two hours.
- **Proof:** `server/test/skyfall1230.test.ts`, a real server with a stand-in for the sim peer; it failed before. Whether the
  platform carries him again in the engine only a run can say: s2117, unrun.
- **Needs:** server rebuild, and finding 529 in the peer (it takes him back up). OT3-2422.
