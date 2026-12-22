# 565: a guard chasing one player could be beaten by anybody else for free

- **Where:** `mwmechanics/mechanicsmanagerimp.cpp` (`canCommitCrimeAgainst`, `actorAttacked`, `commitCrime`,
  `reportCrime`), `mwmechanics/aisequence.cpp`.
- **What the player sees:** a guard is running after your friend. You hit him: no bounty, and he does not
  defend himself. You can kill him like that, for nothing. If you assault somebody in front of him instead,
  he does not come after you either.
- **Who:** everyone near a guard who is after somebody, and the guard's town. **Severity:** medium. A blow on
  a unique, peaceful NPC forks into the attacker's own copy, which chases nobody; 344 of the 391 guards placed
  in the three game files respawn or have a Fight of 80 or more, so their blows land on the shared body.
- **Root cause:** while a guard is on his way to arrest the player, the original game takes the player's blow
  as no new assault and he does not fight. The engine asked "is he pursuing anybody?", the same question as
  "is he pursuing you?" with one player only.
- **Fix:** `AiSequence::isPursuing(target)`, asked with the attacker or the criminal in all five places. The
  player he is after is still spared, as before. A guard who sees a second criminal goes after that one
  first, then back to the first. Single player is unchanged: every pursuit there is after the player.
- **Proof:** Lua runner, the `finding 565` source checks (5 failed first), and the syntax gate with gcc and
  clang. This is C++ that has been compiled for syntax only, **not run**. Scenario s1813 (unrun) is the
  proof to take after the build. Needs a sim peer rebuild. Plane OT3-2010.
