# 749: a commanded creature stayed at the door while its caster went on

- **Where:** `openmw/files/data/scripts/mp/actors.lua` (`summonsOf`), called from `global.lua` `MP_PlayerCellChange` on the sim peer.
- **What:** a creature under Command Creature follows its caster. In the original it also comes through doors and on
  silt striders, boats and guild guides (the engine carries every actor whose package follows the player). Here the
  sim peer carries a player's recruited followers and, since finding 084, their summons. A commanded creature is
  neither, so it stood at the door until the spell ended.
- **Reproduce:** command a creature outside a cave and walk in.
- **Who:** everybody who casts Command Creature, alone or with friends. **Severity:** medium.
- **Fix:** a creature held by a Command of this player (the spell names its caster, and its strength reaches the
  creature's level, as the engine judges it) is carried like a summon: within 800 units, fighting or not, and not on
  Recall or an Intervention.
- **As in the original:** when the spell ends indoors, the creature stays there.
- **Unchanged:** humanoids and peaceful placed creatures cannot be commanded at all (OT3-169, finding 881), and a
  stranger's summon or companion cannot be taken (964).
- **Proof:** Lua runner "finding 749", failed before. Not run with an engine. Client Lua: peer rebuild, and an engine
  rebake so both carry the same scripts. OT3-2400.
- **In a browser:** `s1982` (a rat under Command Beast, a friend watching) plays this with real clients and the real sim
  peer. Written, not run yet.
