# 297: Dagoth Ur kept his Fire Shield after the Heart fell (his script read the shared Heart)

- **Where:** `openmw/apps/openmw/mwscript/interpretercontext.cpp` (`getMemberLocals`),
  `mwscript/ref.cpp` (`phaseView`), retail scripts `DagothUrCreature2` (on `dagoth_ur_2`) and
  `LorkhanHeart` (on `heart_akulakhan`).
- **What:** DagothUrCreature2 picks Dagoth Ur's elemental shield from `"heart_akulakhan".countHits`
  (0 = `dagoth_ur_shield_01`, Fire Shield; 4 = none) and returns before that code once
  `HeartDestroyed` is 1, so the shield he holds at that moment stays for the final fight. On the
  sim peer (script classes off) A's Keening blows count on A's fork of the Heart, but the member
  read was a plain id search (`World::getPtr(id)`, no OT3-562 `phaseView`), and the shared Dagoth
  Ur's own script has no causer and no phase tag anyway: it read the untouched original (countHits
  0), re-added shield_01 every frame, and kept Fire Shield after the Heart fell. Vanilla removes
  every shield at the fourth hit.
- **Reproduce:** destroy the Heart with Keening (s1700), read dagoth_ur_2's effects.
- **Who:** every player finishing the main quest on the peer. **Severity:** medium (the final
  fight is harder than vanilla; the ending is not lost).
- **Fix:** `phaseView(found, reader)` is shared (`ref.hpp`); both `getMemberLocals` overloads
  resolve the named object through it (reads and `set "x".var` writes); and a shared actor's
  causer-less read, after its own phase tag, follows the player avatar it is fighting
  (`AiSequence::getCombatTarget`, `avatarPlayer > 0`, `variantInPhaseOf`). With no avatar target,
  the original as before. Engine + peer (rebake and tier2 rebuild).
- **Proof:** Lua runner "finding 297" (4 source checks; failed before, pass now); OT3-562 checks
  updated to the new signature. syn-hooks ok (no hooks, OMW_TEST_HOOKS, __EMSCRIPTEN__).
  Scenario s1700 (unrun; adds a test-hook `fshield` field to actorProbe). Plane OT3-1778.
