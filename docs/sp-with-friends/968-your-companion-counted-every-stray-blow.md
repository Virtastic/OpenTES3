# 968: your companion counted every stray blow, and the fourth lost it to you

**Where:** `scripts/mp/companion.lua` (the hit handler), `scripts/mp/combat.lua` (`noteFriendly`). Plane OT3-2261.

**What a player sees.** You travel with a quest companion for an hour. Now and then, in a fight, your sword or your spell
catches it. The fourth time, whenever that is, a copy of your companion turns on you and tries to kill you.

**Who is affected:** everybody with a unique companion that does not attack on sight (the escorts and quest companions), alone
or with friends. High.

**Cause.** In the original game a companion forgives **every** blow of its leader while it is fighting somebody, and a fight
that ends clears the count. Only four blows outside a fight turn it. The engine still does that. But a blow at a unique
person is judged first by our scripts, which decide whether it opens a private fight, and they kept a count of their own:
of all blows, fight or no fight, for as long as the simulator ran. Spells and enchanted strikes had one more such count.

**Fix.** Both counts follow the engine's rule. While the companion fights somebody else, its leader's (and a party
friend's) stray blow or spell is a friendly hit that counts for nothing. When a fight begins or ends the count is cleared.
Not forgiven: the blows of somebody the companion is fighting, and those of a friend in a duel with its leader.

**Proof.** Lua runner, "finding 968" (nine checks failed first: the fourth blow in a fight with a bandit turned it). Vanilla's
rule: `mwmechanics/combat.cpp` `friendlyHit`, `aisequence.cpp`. Found by reading; no scenario has run.

**Needs** a peer rebuild.
