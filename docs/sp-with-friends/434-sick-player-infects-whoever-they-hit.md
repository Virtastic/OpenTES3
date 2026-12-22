# 434: a player with a disease infected the NPCs, creatures and friends they hit

- **Where:** `openmw/apps/openmw/mwmechanics/disease.hpp` (`diseaseContact`), on the sim peer.
- **What:** in Morrowind nobody catches a disease from the player. Here a player with Ataxia, Witbane or
  Corprus gave it to whoever they hit in melee: 2.5% per landed blow and disease (retail
  `fDiseaseXferChance`). The victim could be a shared NPC or creature, or a friend in a duel. A creature
  infected this way passes it on by its own blows, so a friend could catch Corprus from it.
- **Who:** anyone fighting near a sick player. The main quest gives every player Corprus for a while.
  **Severity:** high (a lasting disease on a character or a shared NPC, with no visible cause).
- **Evidence:** the real header, compiled and run: 20000 blows by a sick avatar infected an NPC and a friend's
  avatar. By reading: the record's spell list, diseases included, is put on the avatar (`avatars.lua`). Live, a
  player caught Witbane from a rat on 2026-12-18, so sick avatars exist. No infection by a player was seen in
  the log, and nothing logs one.
- **Root cause:** the rule excluded `getPlayer()` only. On the peer the blow comes from the avatar.
- **Fix (OT3-1868):** a player's avatar is no carrier either (`isPlayerOrAvatar`).
- **Proof:** `server/test/avatardisease.test.ts` with `wasm-build/disease-hosttest/test.cpp` (two checks failed
  first; controls: the single player never infected anyone, players and NPCs still catch from sick creatures).
  Needs a peer rebuild. No scenario has run.
- **Left:** an NPC already infected on the live world keeps its disease; not looked for.
