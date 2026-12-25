# 429: every melee blow was a random chop, slash or thrust, whatever the player swung

- **Where:** `avatar.lua` (`controls.use`), `player.lua` `inputTick`, `mwmechanics/character.cpp`
  `updateWeaponState`.
- **What:** a player's melee attack is a thrust moving forward or back, a slash moving sideways and a chop
  otherwise, or the weapon's best attack with "Always Use Best Attack" on. The player's own screen showed
  that. The blow that counts is the avatar's on the peer, and it was one of the three at random.
- **Cost:** over the retail weapons, a random attack against the weapon's best averages 50% for spears, 60%
  for one-handed axes, 64% for close two-handed blunt weapons, 66% for two-handed axes, 72% for one-handed
  blunt, 82 to 87% for long blades and 90% for short blades. An iron spear thrusts for 6 to 15 and chops for
  2 to 4, so two hits in three did next to nothing.
- **Who:** every player in every melee fight, alone or with friends. **Severity:** high.
- **Evidence:** live, damage per landed blow matched with weapon and swing strength. For the two players with
  the most blows, an even mix of the three attacks fits within 1 to 2% (48 blows: 19 chops, 13 slashes, 16
  thrusts; 34 blows: 11, 13, 10); no single attack fits better than 13%. A third player's 20 blows fit badly
  either way (17%).
- **Root cause:** the engine asks for the movement-based or best attack for its own player only. `avatar.lua`
  pressed `use = 1` (`Any`), and for a body without AI that means `getRandomAttackType`. The input format once
  reserved bits 4-5 for the attack; the weapon and spell stance took them and the attack was dropped.
- **Fix (OT3-1843):** `shared.attackKind` repeats the engine's rule for the owner's press and input bits 6-7
  carry it; `avatar.lua` presses that attack (`AttackType` Chop, Slash, Thrust) and keeps it for a tap still
  waiting to start. `mp.bestAttack` reads the player's setting. Bare hands with best attack on stay random, as
  in the engine. The server forwards the byte unchanged.
- **Proof:** Lua runner "finding 429" drives the real `inputTick` and the real `avatar.lua` (17 checks failed
  first). Needs an engine rebake and a peer rebuild together: either half alone still gives a random attack.
  No scenario has run.
- **Left:** other players' screens still draw every melee swing as a chop (`puppet.lua` `swingKind`). Looks only.
