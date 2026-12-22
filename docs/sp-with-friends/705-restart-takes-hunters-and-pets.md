# 705: a crash of the sim peer, or any restart of the server, took the hunters a quest counts and bought pets

- **Where:** `server/src/core/worldstate.ts` `purgeNamedActors`, `objects.lua` `MP_ObjectPlace` (sim peer).
- **What:** finding 636 keeps a living hunter that a character's quest counts until its owner is back, and 270 keeps a
  bought pet. Finding 445 drops the rows of a peer that is gone, and dropped these with the rest: at a crash of
  the peer, and at **every clean stop of the server** (a deploy, a scheduled restart), because the peers leave before
  the world is saved. `huntercount` is saved with the character and stayed at the number that was alive, so BM_Ceremony2
  50 (BM_BearHunt1/2 the same) never came; the pack rat was gone with what it carried.
- **Who:** anyone in the werewolf branch or with a pet of Rerlas Mon while the server or the peer restarts.
  **Severity:** high (the main quest of Bloodmoon ends; stored items lost).
- **Fix:** a living private spawn that waits for its owner keeps its row when its peer goes, and the next peer builds
  it from the record, under its world's key (`phase` in the peer's cell state). Untagged, as such a row was built
  until now after a hard stop, everybody's avatar would have met it. The next peer is told whom the pet follows.
  An ambusher, a summon and a levelled creature go with their engine, as before. The enemy a quest needs dead
  (finding 481) was already placed again.
- **Proof:** `server/test/huntsurvivespeer.test.ts` (both seen failing: no hunter after the peer's end, none after
  `close()` and a new start), `namedactorskeep.test.ts` unchanged, Lua runner (705). Not played. Needs a peer rebuild
  (server) and an engine rebake for the peer's Lua.
- **Ticket:** OT3-2154.
