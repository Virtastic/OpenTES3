# 371: a player downed mid-air respawned in the air and died again from the fall

- **Where:** server, `server/src/core/downed.ts` (`fell`), `server/src/net/connection.ts`
  (handleMove, the downed branch). Only with `[rules] downed = true` (off by default, OT3-406).
- **What:** OT3-859 pins a downed body's pose and revive spot to the pose taken at the down.
  A player downed while levitating (or mid-jump off a ledge) is dead in the engine, so the body
  falls (`World::isFlying` is false for the dead), but the server kept the spot in the air.
  A bleed-out or a give-up with no temple or shrine visited respawned them "where you fell", up
  in the air with no levitation, so they fell and died again. A reviver standing beside the
  body on the ground was also out of range, because the range check is 3D.
- **Reproduce:** downed = true, two friends, A has visited no temple. A levitates 1500 u up and
  is killed, then gives up or bleeds out. A comes back at z 1500 and dies from the fall.
- **Who:** downed-mode servers only. **Severity:** low (the mode is off by default), and high
  for the player when it does happen (a death loop).
- **Default mode checked (no defect):** with `downed = false`, nothing pins poses during the
  60 s death wait (core/deathwait.ts). The client and the peer keep streaming the falling
  corpse, so `posOfPlayer` holds where it landed when the respawn runs.
- **Fix:** `Downed.fell()` accepts a straight drop of the body's own frame (48 u or less
  sideways, z only going down, at most 20 000 u) and moves the spot and the pose down with it.
  The pose is relayed to others. A slide or a rise is still refused (OT3-859).
- **Proof:** `server/test/downed-pinned.test.ts`, "a body downed mid-air falls to the ground".
  It failed before the fix (z=1500) and passes after; the downed* tests also pass. Needs a peer
  (server) rebuild only. OT3-1760. Scenario: none.
