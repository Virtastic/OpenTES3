# 1522: a spell cast again before it ran out stayed on the player and was gone from the body

- **Where:** `openmw/files/data/scripts/mp/global.lua` (`MP_AvatarActiveSpells`, the ends).
- **What:** you levitate, fly on and cast Levitate again before the first one is over, as everybody does. On your screen you
  stay up. Your body on the simulator sometimes had no Levitate at all from then on: it fell, and you were pulled down
  after it. The same with Water Walking, Water Breathing, Invisibility, Shield, Feather, a Fortify, from a spell or from the
  same ring; and on a friend's screen, where you turned visible or fell.
- **Why:** a spell cast again replaces itself: for one frame the engine lists the old and the new one. The page looks ten
  times a second; when a look fell on that frame it told "a new one" now and "the old one is over" with the next look.
  By then the simulator's copy had replaced the old one too, and the end took off the only one there: the new one.
- **How often:** by reading, one frame in the three to four between two looks at 30 frames a second, so about every third or
  fourth repeated cast, and nearly each one on a slow computer.
- **Reproduce:** Lua runner, "finding 1522". In the game: Levitate over a drop, cast it again some times while up.
- **Who:** every caster, alone too. **Severity:** high (a fall from a height).
- **Fix (OT3-2717):** the rule finding 1371 made for two identical potions holds for everything: when the body has no more of
  a record than still run for its owner, an end takes nothing off.
- **Seen beside it, open:** two creatures' same spell on one player (two scribs, two bonewalkers): when the first one's ends
  on the player's side a moment before the simulator says so, it is told as a cure, and the second one's ends with it. In the
  player's favour, both sides agree; read, no test.
- **Proof:** Lua runner "finding 1522" failed before and passes now, with the end of the new cast as control; the checks of 1371
  and OT3-2347 still pass. Engine rebake and peer rebuild (the same script runs on both). No game has run.
