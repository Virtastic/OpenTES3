# 927: a friend coming into view, their new armour and a night's attacker were read with the game stopped

- **Where:** `global.lua` (`spawnPuppet`, `rebuildPuppet`, `pushEquipmentToPuppet`), `mwgui/waitdialog.cpp`,
  `Scene::collectCellFiles`.
- **What:** the read-ahead goes by a cell's own list. Whoever is in no list was read by the frame that drew them, the
  game stopped meanwhile: another player's race, face and gear, a change of armour, a Dark Brotherhood assassin, the
  creature that wakes a sleeper.
- **Live** (216 h to 2026-12-22): 5 reads over 0.3 s are the assassins' armour (3.1 s in all, up to 1 s each), one is
  robes and rings (0.8 s). A friend's body cannot be told from an NPC's in the log.
- **Who:** everyone who meets other players, and who sleeps after the Dark Brotherhood has their name.
  **Severity:** medium.
- **Fix (OT3-2279):**
  - `Scene::prefetchBodies` names what a body and its gear load, by the rule of a cell's own actors.
  - A client asks for a friend's files first and shows the body, the new look or the new gear when they are here
    (`bodywait.lua`), 6 s at most. Until then a friend already in view keeps what they have on; one who has just come
    into view is not drawn yet. The simulator never waits.
  - Opening the Rest window fetches the assassins (15 pieces, most of them shared with other gear) and the creatures
    of the region's sleep list, in the background.
- **Not covered:** a body changing into a werewolf, summoned creatures, creatures a quest script places, the player's
  own new gear. Holding a placed creature back would lose the messages about it (a blow, its death).
- **Proof:** the Lua runner ("finding 927", failed first), `bodywait.test.ts`, `s2027plan.test.ts`. s2027 (unrun) has a
  friend change armour before a client with a cold store, against `?bodywait=0` on the same bake. **Engine rebake and
  page, together.** Live: `[mp] player #n: gear read ahead for 0.8 s`.
