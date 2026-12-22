# 576: a friend's copy fell flat after every drop of 7 m while the friend ran on

- **Where:** `mwmechanics/character.cpp`, the landing in `CharacterController::update`.
- **What:** a friend jumps off a canton, a cliff or a roof and runs on. On your screen they fall flat on the ground,
  lie there until the animation is over, and are then behind the friend.
- **Who:** everybody who watches a friend come down 482 u (6.9 m) or more. **Severity:** medium.
- **Reproduce:** a friend with Acrobatics 30 drops 600 u beside you.
- **Root cause:** every engine judges the landings of the bodies it draws. The copy has the skills of the first NPC
  record in Morrowind.esm, Acrobatics 5. The loss is worked out with that, and a loss above the Acrobatics (times
  the fatigue term) floors the body. With the retail settings and full fatigue that is a drop of 482 u for the
  copy, 1009 u for a friend with Acrobatics 30, 1666 u with 50 and 3192 u with 75.
- **Fix (OT3-2039):** on a client, a friend's copy does not judge its own fall. A fall that floors the friend already
  reaches the copy with their bars (finding 382), and so does the health they lose. NPC copies are as before:
  they have their own record's skill.
- **Traffic:** no change.
- **Proof:** the distances come from the engine's formula with the settings read from the retail Morrowind.esm. Lua
  runner "finding 576" reads the condition from the source (two checks failed first); the syntax gate passed. The
  compiled code has not run, and it was not looked for in the live log, which has no line for it. Needs an engine
  rebake.
