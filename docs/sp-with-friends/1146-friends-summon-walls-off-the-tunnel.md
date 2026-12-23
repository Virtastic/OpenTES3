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
- **Fix:** a player and whoever serves another player walk past each other, on the simulator and on every screen: a page is
  told whose a creature is (see "The first game"). This is about movement only: blows, arrows and spells meet the
  same bodies as before. Your own summon still stands in your way, as in the original. Two creatures do not pass each
  other, but whoever has stepped aside twice and got nowhere (finding 1232) walks past a player's summon as well: a summon behind
  another one, an escort with a summon in its doorway. Not in a fight.
  With `[rules] playerCollision` or pvp everywhere on, all are solid as before.
- **Not covered:** in a fight a summon behind another player's summon in a tunnel waits there until the first one moves.
- **Proof:** `server/test/tunnelpets1146.test.ts` compiles the real `phasefilter.hpp` against a stand-in for the bodies (failed before)
  and checks the wiring in the source; the syntax gate.
- **The first game (s1935 on 60271e3a, 12-23): FAIL, on the page.** B walked at A's scamp six times and never came nearer than 51 u to
  its middle; in the cave C got no nearer than 87 u to A. The page asks its copy of a summon whom it follows, and nothing had ever told
  it: a page hears a follow that a player claimed (a hireling, a bought animal), while a summon's is made on the simulator, whose
  master there is an NPC body, and `companion.lua` reports real Players only. The simulator now says it (`serves`, a player's
  number, on `ActorEquip`): when the summon appears, when it changes, and to whoever comes in later or reloads. A commanded creature
  carries it the same way, a second later. A creature that serves no player is said to serve nobody, and still blocks.
- **The same gap elsewhere:** the sneak sign (finding 1526) and the witnesses of a theft are asked on the page, which knew neither a
  friend's summon nor your own: it put the sneak sign out. Mended with the same number. Whose summon may be struck, healed or
  shielded (1549, 971, 1790) is asked on the simulator, which reads the summoner directly: not affected. The Travel window does not
  count your own summon as a fellow traveller, as the original does: a fare too low, left as it is.
- **Proof of that:** `tunnelpets1146.test.ts` (engine wiring, server), the Lua runner ("finding 1146"); not seen in a game: `s1935`.
- **Needs:** engine rebake and peer rebuild. OT3-2538.
