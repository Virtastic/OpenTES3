# 705: a crash of the sim peer, or any restart of the server, took the hunters a quest counts and bought pets

- **Where:** `server/src/core/worldstate.ts` `purgeNamedActors`, `objects.lua` `MP_ObjectPlace` (sim peer).
- **What:** finding 636 keeps a living hunter that a character's quest counts until its owner is back, and 270 keeps a
  bought pet. Finding 445 drops the rows of a peer that is gone, and dropped these with the rest: at a crash of
  the peer, and at **every clean stop of the server** (a deploy, a scheduled restart), because the peers leave before
  the world is saved. `huntercount` is saved with the character and stayed at the number that was alive, so BM_Ceremony2
  50 (BM_BearHunt1/2 the same) never came; the pack rat was gone with what it carried.
- **Who:** anyone in the werewolf branch or with a pet of Rerlas Mon while the server or the peer restarts.
  **Severity:** high (the main quest of Bloodmoon ends; stored items lost).
- **Fix:** two agents found this in the same hour (this one and [903](903-pack-animal-lost-at-peer-restart.md)); both
  fixes were merged. 903's rule is the one kept: every private spawn's row stays when its peer goes, and is swept by its
  own rule only; the next peer builds it under its world's key (`own`). The second rule and its second key (`phase`)
  are taken out again.
- **Proof:** `server/test/huntsurvivespeer.test.ts` (both seen failing: no hunter after the peer's end, none after
  `close()` and a new start), `namedactorskeep.test.ts` unchanged, Lua runner (903). Not played. Needs a peer rebuild
  (server) and an engine rebake for the peer's Lua.
- **Ticket:** OT3-2154.
