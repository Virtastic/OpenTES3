# 961: a friend standing by the enemy took your swing or arrow, and the enemy was not hit

**Where:** `mwmechanics/combat.cpp` (`getHitContact`), `mwworld/projectilemanager.cpp`, `mwphysics/projectile.cpp` and
`projectileconvexcallback.cpp`, on the sim peer. Plane OT3-2144.

**What a player sees.** You fight a rat beside a friend. Your blade passes through the rat and nothing happens: no
damage, no miss sound that makes sense. The same with an arrow shot past a friend's shoulder. The more friends in a
fight, the more blows are lost. A stranger, or anybody's summon, can stand in the way and take them all.

**Who is affected:** everyone who fights beside somebody. High.

**Cause.** The peer gives a swing to the nearest body in the arc, and a shot to the first body in its path. In single
player nobody of yours is ever there. The other player's body then refuses the blow, because there is no duel, and the
blow is spent. The enemy behind was never asked.

**Evidence.** Live, nine days of log: 488 player blows met a body, and 38 of them met another player's. The peer logged 34
as refused ("pvp pair not listed"; it logs one a second at most), most of them between two blows at a creature.

**Fix.** A player's swing or shot goes past another player's body, or a creature they summoned, unless the two may fight
(the same pair table as everywhere: duel, both flagged, Arena). It then meets whoever stands behind. A companion is still
met, because the fight may become the attacker's own copy of it.

A second fault made half of that useless for shots, and touched every NPC archer too: when an arrow went past somebody
who is not its target, an enemy right behind them was not tested in that step. The order of the two questions is
changed.

**Proof.** `server/test/friendlymatrix.test.ts`: the rule for all 306 pairs, compiled on the host, and where the engine
asks it; three of four cases failed first. The second fault was shown with the real Bullet library in a throwaway
program: friend at 100, enemy at 130, one step of 200. Enemy hit 0 before when the friend was tested first, 1 after.
Syntax gate ok. No scenario has run.

**Its neighbour, OT3-3675 (in the 1 January release, not played).** Of two things within one step of a shot (about 50 units at 3,000
units a second), the one struck was the first Bullet told of, not the nearest: somebody close behind a wall, a door,
the surface of water or another person could be struck through it, and the shooter's page, a friend's page and the peer
could each choose another. The shot is settled once now, after the step, with the nearest
(`ProjectileConvexCallback::settle`), and a shot that has struck already, which stays on the skin of what it struck until
the end of the frame, no longer shields it from a friend's. Left over: when a shot starts touching two bodies at once,
point blank, the first one told is struck, so there the pages may still differ. To be noticed: somebody just under the
surface could be struck from above by luck of the order; now the water always takes the shot. OpenMW still has the old way. `server/test/nearesthit3675.test.ts`: every case in
every order, green. And with the real Bullet library in a throwaway program on 27 December, 46,917 random steps past one to six bodies (walls of triangles, doors, people, water) for arrows
and for spells: before, 7,587 struck something that was not the nearest and 828 were wrong about the water; now none. Needs an engine image and a peer image.

**Needs** a peer rebuild. On your own screen an arrow still stops at a party member's body, though it goes on for the
peer.
