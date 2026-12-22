# 1125: a Fortify Health, Magicka or Fatigue ended with less than you had before it

- **Where:** `avatar.lua` (`mpAvatarStats`, the revive), `avatars.lua` (`avatarStatsTick`), `identity.lua` (`trackLocalChange`,
  the wolf's bar), all in `openmw/files/data/scripts/mp/`.
- **What:** while a Fortify or a Drain of a bar ran in the shared world:
  - the simulator's copy of the player was cut back to its base at the next refresh of its record (an item picked up, a skill
    raised) or the next heal or cast. The effect's end then took its points off all the same: 60/60 health with Fortify
    Health 50 ended at 10, and with a Fortify larger than the base the end could take the last point;
  - the owner's client claimed the Fortify itself as a heal (and its end as a spend of magicka), on top of the copy of the
    effect the simulator runs;
  - a cast from a fortified pool cost more than its price (the bar fell to the base as well).
- **Reproduce:** drink a Fortify Health potion at full health, pick something up, wait for the end of the potion.
- **Every Orc and Redguard:** Berserk is Fortify Health 20 and Fortify Fatigue 200, Adrenaline Rush is Fortify Health 25. An
  Orc with 160 fatigue was cut from 360 to 160 and stood at -40, on the ground, when Berserk ended (worked out from the
  rules, not seen in a game).
- **Who:** anybody with a Fortify or Drain of a bar, alone or with friends. **Severity:** high. Not seen in the live log, which
  has no line for it.
- **Cause:** the scripts asked the bar's `modifier`. This engine never sets it: `spelleffects.cpp` (`adjustDynamicStat`) moves
  only the current. So finding 245's maximum was always the base in the game. The Lua tests set a modifier by hand, which is
  why they passed.
- **Fix (OT3-2252):** `shared.barEffects` reads the running Fortify and Drain from the active effects (an ability's Fortify,
  which moves the base, is left out); `shared.barAfterEffects` and `shared.barChanged` follow the engine's own rules
  (`stat.cpp setCurrent`).
- **Proof:** `wasm-build/lua-tests/run.lua`. The tests of the bars now move the current and the active effects, as the engine
  does: 14 of them failed before the fix. The engine's part (no modifier) is read from the C++, not seen in a running game.
  Engine rebake and peer rebuild (the scripts run on both). No scenario has run.
