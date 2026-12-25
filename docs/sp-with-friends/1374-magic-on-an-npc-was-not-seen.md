# 1374: a burning, poisoned or shielded NPC looked untouched, an opponent in a private fight showed no magic at all, and Falco's poison was never noticed

- **Where:** `actors.lua` (`MP_ActorEffects`, `effectsBeat`), `variants.lua` (`broadcast`), `effectfx.lua` (`recordOf`).
- **What:** the simulator tells the players which visible magic an NPC or creature is under. Three things were lost:
  - A spell that is only a glow (Fire, Frost, Shock, Poison, Shield and the elemental shields) was sent and then left out by the
    players' games, which took only spells with a visible effect such as Invisibility. Nobody saw a body burn.
  - The copy that stands for an NPC in a private fight (every peaceful or quest person a player fights) told nothing. An opponent
    who drank Invisibility stood there solid, a paralysed one gave no sign, a levitating one jerked.
  - What a ring, scroll or enchanted blade had cast had no glow (as finding 1370 for players).
- **The quest:** in Bloodmoon's East Empire line Carnius gives a poisoned arrow for Falco Galenus. The script `colonyfalco`
  runs in the player's own game and asks whether Falco is poisoned and blind (`GetEffect`). His copy there never was, so
  `CO_12a` did not reach 40. Named as open in finding 480. `giantscript` and `karstaagtrollscript` (fire stops the healing of the
  frost giants and Karstaag's trolls) ask in the same way.
- **Reproduce:** Lua runner, "finding 1374".
- **Who:** everyone who fights with or against magic; the quest for anyone on Carnius's side. **Severity:** medium.
- **Fix:** private copies send the same as shared actors, to the players of that fight alone. The glowing effects are put on
  the copy at a size of 0, so they do no harm there and `GetEffect` answers as in the original. Blind is sent too.
- **Kept:** the beat is one second, so a burn of one second shows late and briefly.
- **Proof:** Lua runner "finding 1374": 8 checks, all failed before (one is a control). That an effect of size 0 answers `GetEffect` is read in
  `spelleffects.cpp` and `miscextensions.cpp`, not run. The quest has not been played. Engine rebake and peer rebuild. OT3-2517.
