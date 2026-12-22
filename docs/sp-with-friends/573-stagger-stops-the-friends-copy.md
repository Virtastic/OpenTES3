# 573: a friend hit on the move stopped for a second on your screen; your own body never staggered

- **Where:** `puppet.lua` `playFlinch`, `player.lua` `MP_SelfStats`, `shared.lua` `newFlinch` (new).
- **What:**
  - A friend who takes a blow while backing off or circling stood still on your screen for a second, then was
    dragged or teleported to where they really were. In a long fight that is most of the time.
  - You never saw your own body stagger in third person.
- **Who:** everybody who fights beside a friend; everybody in third person. **Severity:** medium.
- **Root cause:** the hit animations run 1.0 to 1.13 s (`xbase_anim.kf`, `hit1` to `hit5`). The copy played them on the
  whole body, over the walk on the legs, and the engine moves a body by the animation its legs play
  (`character.cpp`, `animation.cpp` `runAnimation`). The friend's own game does not hold their feet (finding
  427), so the copy fell behind by a second of movement per blow. The other half: the blow lands on the peer, so
  the player's own engine never starts its stagger (left by findings 427 and 430).
- **Fix (OT3-1970):** `shared.newFlinch` plays the stagger for both. Standing still it takes the whole body, as in
  the game. On the move it plays from the waist up, and legs already taken are given back when the body sets
  off. NPCs and creatures keep the whole body: their real body stops for the blow on its holder.
- **Traffic:** no change.
- **Proof:** Lua runner "finding 573" on the real `puppet.lua` and the real `MP_SelfStats`. A friend moving at 200
  u/s and hit every 1.5 s: 4 teleports in 7 s before, none after. Controls: standing still, an NPC, no blow, a
  knockdown, the killing blow. Needs an engine rebake. No scenario has run.
- **Left:**
  - With a weapon drawn the engine shows the weapon stance over the stagger on the upper body, here as in the
    original, so an armed player on the move shows none.
  - For the maintainer: finding 427 says the engine never stops the feet for a stagger. It does
    (`character.cpp`: `isRecovery()` zeroes the movement for the length of the hit animation), for the player
    too. We do not, since 427. That is easier than the original game; it was left as it is.
