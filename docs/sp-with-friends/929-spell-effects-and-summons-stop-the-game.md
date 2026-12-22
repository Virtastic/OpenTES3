# 929: spell effects, summoned creatures and bound items were read with the game stopped

- **Where:** `CastSpell::playSpellCastingEffects`, `ProjectileManager`, `playEffects`, a summoned creature's puppet.
- **What:** the first cast, bolt, hit and burst of each school, whoever casts, was read by the frame that showed it. So were the
  creature a player summons (4 to 14 MB each) and a bound weapon.
- **Who:** everyone who casts or is cast at. **Severity:** medium.
- **Fix (OT3-2370), in idle time (finding 928's list), each once a session:**
  - every effect of the game: 28 MB of the archives, 12 of it not in a new game's own download;
  - the pictures of things in the menus: 8 MB, 2 of it new;
  - the creatures and bound items the player's own spells, powers and enchanted things can call. All twenty would
    be 94 MB, so only those.
- **Not covered:** a cast in the first moments, before the list has come to it, still reads in the frame. A creature another player summons
  is named by nobody.
- **Proof:** `idleaheadrules.test.ts` reads the wiring; s2028 (unrun) summons a scamp and logs the download. **Engine rebake and page, together.**
