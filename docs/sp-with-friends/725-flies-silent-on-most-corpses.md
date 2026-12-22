# 725: the flies on most corpses were silent

- **Where:** `server/tools/scan-quests.mjs` (`isAmbient`); retail script `Sound_Flies`, on 58 bodies and containers
  placed 192 times (Addamasartus, most ancestral tombs, Kogoruhn, the Dagoth Ur facilities).
- **When:** with `[sharing] scriptClasses` on, the setting the release ships with. Live runs with it off and is not
  affected.
- **What:** the buzzing that tells you a body lies ahead was missing. 117 of the 189 bodies indoors were never
  heard; the other 72 only until you had walked away from them once.
- **How to reproduce:** script classes on; enter Addamasartus and walk up to the corpse.
- **Who:** everyone, alone or with friends. **Severity:** low (sound only).
- **Root cause:** the script plays a looping sound on its own object whenever it finds it off. The engine neither
  starts nor keeps such a loop further than 2000 units from the listener (`SoundManager::remove3DSoundAtDistance`).
  The other ambient scripts run in every engine (OT3-307), but this one sits on actors, and a script on an actor was
  always the sim peer's, because the peer animates actors. The peer's loop is passed on once, when a player comes
  in; anything further off than 2000 units at that moment stayed silent. 117 bodies stand further than that from
  every door of their cell.
- **Fix (OT3-2238):** a script that only plays a sound on its own actor is ambience and runs in every engine. One
  that plays an animation on an actor stays the peer's. In the three retail files this moves `Sound_Flies` and
  nothing else.
- **Proof:** `peermemberwrites.test.ts` (no script of the retail files may loop a sound on the peer only; it named
  `sound_flies` before) and `questscan.test.ts` (flies on a body run everywhere, a dance does not). The distances were
  counted from the game files. **Not proved:** not listened to; no browser run.
- **Needs:** a peer image rebuild (tables).
