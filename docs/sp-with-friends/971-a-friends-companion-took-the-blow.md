# 971: a friend's companion in the way still took the blow

**Where:** `openmw/apps/openmw/mwmp/playersides.hpp` (`strikePassesBy`), `mwmechanics/actorutil.cpp`. Plane OT3-2297.

**What a player sees.** You fight a bandit together with a friend and the friend's companion. The companion stands a step
nearer. Your swing or arrow goes to the companion, does nothing to it, and the bandit is not hit. The same with a
stranger's hireling, pack animal or commanded creature in the way.

**Who is affected:** parties with a companion, and everybody beside somebody's hireling. Medium.

**Cause.** Finding 961 lets a blow pass by a body the striker may not harm, if nothing can come of the blow. It left out
companions, because a stranger may fight a copy of a unique one. But a friend never can (findings 525 and 963), and of a
hireling, a pack animal or a commanded creature there is no copy. Those blows were refused after they had been spent.

**Fix.** The blow passes by every companion except a unique one of a player outside the striker's party. That one is met, and
the fight opens in the striker's own world, as before. Whether there can be a copy is the question of finding 532
(`forksForStriker`), now asked in one place.

**Proof.** `server/test/friendlymatrix.test.ts`: the table has both kinds of companion, for each attacker, and plays the
rule compiled from the header. The C++ passes the syntax check. s1334 sends its blows straight at the companion, so it still
sees them refused. No scenario has run.

**Needs** a peer rebuild.
