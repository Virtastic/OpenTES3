# 577: a friend's high jump was drawn as a low hop

- **Where:** `player.lua` `sendPose`, `shared.lua` `hopCode`/`hopSpeed` (new), `puppet.lua` `friend.hop` (new),
  `mwmp/puppets.cpp` `setPuppetJump`/`puppetJump` (new), `mwclass/npc.cpp` `getJump`, `mwmp/luabindings.cpp`.
- **What:** a trained friend, or one under a Jump spell, leaps onto a wall or over a rock. On your screen they hop at its
  foot, run against it, and are put on top a second later (findings 458 and 572).
- **Who:** everybody who watches such a friend. **Severity:** medium. Below Acrobatics 40 or so it hardly shows.
- **Reproduce:** a friend with Acrobatics 75, or a Jump spell, jumps beside you.
- **Root cause:** the pose says only that the friend jumped. The copy then jumps with its own stats: Acrobatics 5 from
  the first NPC record of the game and no Jump spell (a copy gets the spells one can see). With the retail
  settings the copy leaves the ground at 289 u/s and rises about 67 u. A friend with Acrobatics 75, half loaded,
  leaves it at 438 u/s and rises about 153 u; 20 points of Jump at Acrobatics 35 give 808 u/s and about 520 u.
- **Fix (OT3-2047):** the pose of a jump carries the take-off speed the friend's own engine worked out, with skill,
  spell, load and fatigue in it. The engine jumps the copy with that speed. An NPC's copy jumps as before.
- **Traffic:** no change, 0 bytes a second. The speed takes the place of the walk ratio in that one pose; nothing
  reads the ratio on a friend's copy. One byte, so steps of 16 u/s, up to 4096 u/s.
- **Proof:** Lua runner "finding 577": the real sender puts the speed in the jump's pose and in no other, sends no
  extra pose, and the real `puppet.lua` hands it to the engine before the jump, within 8 u/s for four heights
  (seven checks failed first). The C++ half is checked as source text, and the syntax gate passed; the compiled
  code has not run and no scenario has. Needs an engine rebake.
- **Left:** in the air the engine steers a body by its Acrobatics, so the copy still turns less in a long jump than
  its friend.
