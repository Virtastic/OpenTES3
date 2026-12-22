# 1373: a spell that was fully resisted looked like a hit that did nothing; the original says so

- **Where:** `spelleffects.cpp` (`applyProtections`, the puppet seam), `puppets.cpp` (`noteResisted`), `avatars.lua`
  (`avatarStatsTick`), `playerstate.ts` (`handleAvatarStatsBatch`), `player.lua` (`MP_SelfStats`).
- **What:** the original tells the caster that the target resisted, and tells the player that they did. Resistance is
  rolled in the simulator, whose engine says these lines to its own player only, and that is nobody. A Fire Bite on a fire atronach
  showed its burst and changed nothing, without a word. A Soul Trap on a creature without a soul was silent too: the
  caster's engine hands the spell over before it comes to that line.
- **Reproduce:** Lua runner and `avatarstats.test.ts`, "finding 1373".
- **Who:** every mage, and everyone with a resistance of 100. **Severity:** low.
- **Fix:** the simulator notes it for the player's body, the next bar report (four a second) carries it to that player
  alone, and their game says its own line. The soul line is said where the spell is cast. No new text.
- **Kept:** several in a quarter of a second are said once.
- **Proof:** Lua runner (3 of 4 failed before) and `avatarstats.test.ts` (failed before), pass now. The C++ is syntax-checked
  only. Not played. Engine rebake, peer rebuild and server rebuild. OT3-2502.
