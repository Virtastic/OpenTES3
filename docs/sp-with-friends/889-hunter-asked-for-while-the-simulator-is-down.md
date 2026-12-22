# 889: a hunter that came due while the simulator was down never stood, and the hunt could not end

- **Where:** `server/src/core/worldstate.ts` (`spawn`, `notePrivateAsk`, `replayPrivateAsks`).
- **What:** a quest script on the player's own engine places an actor with one `PlaceAtMe`, and the server
  passes that ask to the sim peer. An ask made while no peer held the cell was refused, and one the peer had
  not named before it died was forgotten. The script does not ask again.
- **Result:** `hunterScript` (BM_Ceremony2) adds one to `huntercount` in the same breath as it places a
  hunter, every 18 s. A sim peer crash of 20 to 30 s in the middle of the hunt left a count with no hunter behind it.
  The stage waits for exactly zero, so BM_Ceremony2 50 never came. `weretrackerScript` (BM_BearHunt2) counts
  the same way. Any other script's one-time attacker was lost too.
- **How to reproduce:** in the Tombs of Skaalara with the hunt running, kill the sim peer and wait 20 s.
- **Who:** anyone in such a hunt during a restart of the sim peer, alone or with friends. **Severity:** medium
  (rare, but it ends the werewolf line).
- **Fix:** the server keeps such an ask, with its place, for 15 minutes and gives it to the next peer that
  holds the cell, once. An ask whose peer died before naming it is given to the next one in the same way.
  Kept in memory only: a restart of the server itself in those seconds still loses it.
- **Proof:** `server/test/spawnaskoutage889.test.ts` (both cases seen failing without the fix: the new peer is
  asked for nothing). Scenario s2032 judges it on a real engine, not run yet. Server rebuild only. Plane OT3-2391.
