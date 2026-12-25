# 688: a party friend who stood in a doorway shut it for you

- **Where:** `openmw/apps/openmw/mwphysics/physicssystem.cpp` (`isPlayersBody`), `openmw/apps/openmw/mwmp/luabindings.cpp`
  (`setPlayerPuppet`); the rule is in `phasefilter.hpp` (`avatarBodiesPass`, OT3-505).
- **What:** players are not to block players (`[rules] playerCollision`, off). On the sim peer every player's body passes
  every other. On a client a stranger's copy was made intangible with a phase tag, but a party friend's was left solid,
  so that a heal bolt still lands on them. A body is 58 units wide and a doorway about 100 to 130, so a friend in the
  middle of one (looting, in a menu, away from the keyboard) shut it for exactly the people who play with them. With six
  in a corridor everybody was stuck behind the first who stopped.
- **Live:** not looked for; nothing logs it.
- **Reproduce:** two in a party, one stands still in a doorway, the other walks at them.
- **Who:** every party. **Severity:** high.
- **Fix:** the peer's own rule, which is about movement only, now holds on a client too: our own body and every other
  player's copy are players' bodies, and two of them pass while the rule is off. Bolts, arrows and blows still
  meet a friend's body, so nothing about heals changes. With world pvp or `playerCollision` on, everybody is solid as before.
- **Not covered:** your own summon is solid, as in the original game (a friend's was too, until findings 1233 and 1146). A follower steps
  aside for a player who walks at it (the peer runs with the NPC avoidance of finding 292).
- **Proof:** source checks in the Lua runner (seen failing before), the syntax gate on all three files. The collision itself is
  not proven: s1932 (a walk through a friend, first as strangers, then as a party) has not been run. Engine
  rebake; the peer rebuild shares the file and changes nothing there. OT3-2231.
