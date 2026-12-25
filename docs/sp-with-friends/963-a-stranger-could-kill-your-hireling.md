# 963: a stranger could kill your hireling, and a friend's stray swing hurt it

**Where:** `openmw/files/data/scripts/mp/companion.lua` (the hit handler), on the sim peer. Plane OT3-2164.

**What a player sees.** A stranger walks up to your hired guard, your pack guar or the creature you have under Command and
cuts it down. It does not even fight back. A friend swinging at the same enemy hurts it too: the first three blows landed
in full, on a quest companion as well.

**Who is affected:** anybody with a companion near other players. High for the stranger's case.

**Cause.** A blow on another player's follower was asked one thing: does it open the attacker's private fight? For a placed
NPC it does, and yours is untouched. A follower that cannot have a private copy (its record respawns, or it was spawned or
commanded) took the blow itself. Finding 525 stopped the two sides from starting a fight, so the follower stood still for
it. That finding named the damage as open.

**Fix.** A blow that would land on the shared body lands only if the two players may fight (duel, both flagged, Arena). If not,
nothing happens: no damage, no assault, no fight. Unchanged: the leader's own blows (vanilla's friendly hits), an enemy's
blows, and a stranger's attack on a placed quest companion, which is still that stranger's private fight.
With 961 (summons) and 962 (magic) this closes harm to another player's creatures by every road.

**Rule applied.** The decisions do not name companions. This follows "a stranger can never harm somebody who did not agree to
it, and friends do not hurt each other by accident". It changes finding 018, where a friend's first three blows landed.

**Proof.** Lua runner, "finding 963": the real companion.lua, hit by a stranger, a friend, a duel opponent, the leader and an
enemy, for three kinds of follower. Four checks failed first, 5204 of 5204 pass after. No scenario has run; s1334 (finding
018) plays a friend's blows and reads whether they fork, which has not changed.

**Needs** a peer rebuild.
