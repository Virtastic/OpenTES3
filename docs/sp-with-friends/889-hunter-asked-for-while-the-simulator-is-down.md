# 889: a hunter that came due while the simulator was down never stood, and the hunt could not end

- **Where:** `server/src/core/worldstate.ts` (`spawn`, `notePrivateAsk`, `replayPrivateAsks`), and on the page
  `openmw/apps/openmw/mwscript/transformationextensions.cpp` (`holderActorRecord`).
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
- **First fix (server):** the server keeps such an ask, with its place, for 15 minutes and gives it to the next peer that
  holds the cell, once. An ask whose peer died before naming it is given to the next one in the same way.
  Kept in memory only: a restart of the server itself in those seconds still lost it (mended for whoever a quest counts: [2528](2528-just-placed-and-the-server-stops.md)).
- **It was only half of it.** s2032 on 65b8c54f (2026-12-23, script classes on): the simulator was away for 18 s, a hunter
  came due for each friend one second before its end, both counts rose, and 4 hunters stood for a count of 6. The log has
  no trace of the two asks. The first proof (`spawnaskoutage889.test.ts`) sent the ask by hand and so never saw that a
  page sends none.
- **Root cause, the page's half (read in the code, then seen on a page, below):** when the simulator goes, the server says SimReady
  false, and `avatars.lua` `localSummonsTick` turns the engine's `localSpawns` on, so that falls, drowning and the player's
  own summons work without a simulator. The script placements (PlaceAtMe, PlaceAtPC, PlaceItem, PlaceItemCell) read the same
  switch: the actor was built on that page alone and no "spawn" note was written, so no ask left the page. It is not a
  race: every ask in an outage went that way, not only one in its last second.
- **Second fix (page, engine):** `holderActorRecord` asks whether this is a page of the shared world (`isClient`), not
  whether local spawns are on. An actor a script places there is always asked for, and the server keeps the ask. Things
  that are no actors, single player and the simulator are as before. Falls, drowning, summons and levelled lists keep the
  switch. The answer 'unsimulated' places nothing on the page (`MP_ObjectSpawnRefused`, tempId 0: one log line).
- **Seen on a page** (s2032 on 65b8c54f, without the second fix, script classes OFF, 2026-12-23, the first friend's page read
  every second): `localSpawns` off at 21:34:11.8, on from 21:34:12.9 (simReady 0) to 21:34:30.1, off again at 21:34:31.1.
  `huntercount` went from 1 to 2 at 21:34:29.1, inside the outage, and with it came a hunter that has no net id and is no
  puppet: the page's own body. Once the simulator was back it was made a puppet that nobody drives, and it stood on one spot
  (21:34:34 to 21:34:46). Verdict 889 failed as with classes on: 4 hunters in sight of both, counts 3 and 3.
- **What stays:** the server keeps an ask for 15 minutes. In a longer outage the actor never comes, while before the page
  at least had a body of its own.
- **Log:** a script's ask that finds no simulator now writes `world.actor_spawn_unsimulated` (`kept`: given to the next one).
- **Script classes** have no part in it: `hunterScript` and `weretrackerScript` are of class client, and run on the page
  with classes on and with them off.
  In the run with classes off the verdicts 631, 636 and 890 were red too; with classes on, on the same build, all three
  passed. One run each; why was not looked into here.
- **Proof:** `server/test/outageplacement889.test.ts`: the two engine functions, taken from the source and compiled against
  stand-ins, seen failing without the second fix. No host test runs the script command itself or a page in an outage.
  `server/test/spawnaskoutage889.test.ts`: the server's half, also for two friends in one party who ask when the new peer is
  in the world and does not hold the cell yet. **Not played with the second fix: the 889 verdict of s2032 on the
  final build is the proof still to come.** Engine rebake and server rebuild. Plane OT3-2391.
- **Later (finding 2138, January):** the page's `localSpawns` switch is gone altogether: a page makes no creature of its own in an outage, whoever asks for it.
