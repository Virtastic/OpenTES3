# 970: in a duel between two worlds only spells hit

**Where:** `scripts/mp/global.lua` (`applyAvatarPhase`), `scripts/mp/avatars.lua` (`applyPvpPairs`). Plane OT3-2287.

**What a player sees.** Two players agree to a duel in Balmora. One of them has killed somebody there, or finished a quest
that moved somebody. Their swords and arrows go through each other and nobody is hurt. A fireball hurts. So the mage wins.

**Who is affected:** every duel, and every fight in the Arena pit, in a place where the two players' quests differ. The
further the two are in the game, the more places that is. Medium.

**Cause.** The simulator holds every version of a place at once and gives each body the key of its player's version; only
bodies that share a key can touch. That keeps you from striking an NPC who is only there for somebody else. But the two
players carry such keys too, and theirs were different. A spell comes from the caster's own game through the server,
and the server does not ask about versions between players.

**Fix.** While a player may fight another player, their body carries one more key, the same for everybody of whom that is
true. So the two meet. Whether this blow may hurt that player is asked at the blow, as before (finding 961), so two
pairs of duellists side by side do not hurt each other. When the duel ends the key goes.

**Proof.** Lua runner, "finding 970" (four checks failed first). That the engine lets bodies with a shared key meet is the
existing rule (`mwmp/phases.hpp`, `combat.cpp`, `phasefilter.hpp`). Found by reading; no scenario has run.

**Left.** A quest companion that belongs to one version of the place still cannot touch the opponent there. Summons can.

**Needs** a peer rebuild.
