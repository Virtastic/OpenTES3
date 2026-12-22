# 1146: a friend's summon walled off the tunnel

- **Where:** `mwmp/bodypass.hpp` (the rule), `mwphysics/phasefilter.hpp`; whose body it is: `mwmechanics/actorutil.cpp`
  (`bodyMaster`), asked once a second in `actors.cpp`.
- **What:** players walk past each other (finding 688) and past an NPC that calmly walks with a player (finding 1233). A summon,
  a pack animal, and a hireling as soon as it fought, were still solid. They keep behind their master. In single file they
  therefore stand between the master and everybody after them, and only the master can make them move. With six players and
  six summons in a tunnel the first fights alone.
- **Reproduce:** two in a tunnel, the first with a summon; the second tries to reach the first.
- **Live:** not looked for; nothing logs it.
- **Who:** everybody who plays beside somebody with a summon. **Severity:** medium.
- **Fix:** a player and whoever serves another player walk past each other, on the simulator and on every screen: the clients have
  been told whom a summon follows all along (`MP_ActorAI`). This is about movement only: blows, arrows and spells meet the
  same bodies as before. Your own summon still stands in your way, as in the original. Two creatures do not pass each
  other, but whoever has stepped aside twice and got nowhere (finding 1232) walks past a player's summon as well: a summon behind
  another one, an escort with a summon in its doorway. Not in a fight.
  With `[rules] playerCollision` or pvp everywhere on, all are solid as before.
- **Not covered:** in a fight a summon behind another player's summon in a tunnel waits there until the first one moves.
- **Proof:** `server/test/tunnelpets1146.test.ts` compiles the real `phasefilter.hpp` against a stand-in for the bodies (failed before)
  and checks the wiring in the source; the syntax gate. Not walked in an engine: `s1935` is written and unrun.
- **Needs:** engine rebake and peer rebuild. OT3-2538.
