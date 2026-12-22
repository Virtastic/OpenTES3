# 973: harm went on after the duel was over

**Where:** `openmw/apps/openmw/mwmechanics/spelleffects.cpp` (`harmOutlivedItsFight`), `mwmp/puppets.cpp`
(`avatarPlayerOnce`). Plane OT3-2344.

**What a player sees.** Your opponent poisons your summon or companion, and the duel ends. The poison goes on and can kill
it, with no fight left to answer. If the opponent logs out, which ends the duel, his poison on you goes on too.

**Who is affected:** duellists with a summon or companion, and whoever duels somebody who leaves. Medium.

**Cause.** The rule that harm needs permission (finding 962) was asked once, when the effect landed. The player's own body
asks again every frame (`avatar.lua`, `pvp.sweep`), but a summon or companion has no such check. And a caster who logged out has no body,
so the player's check took the poison for the world's.

**Fix.** On the sim peer the engine asks at every tick of a harmful, temporary effect whether the caster's side may still
fight the target's, and takes the effect off when it may not. What a drain or an absorb took is given back, as when a spell
runs out. The engine remembers which player a body belonged to after the body is gone. The harm of the world's own actors, diseases, and everything helpful stay.

**Proof.** `server/test/friendlymatrix.test.ts` failed first; it checks in the source that every tick asks, and what is asked. The Lua runner ("finding
973") shows that a poison leaves the player's own body with the duel; that part already worked. The C++ passes the syntax
check. No scenario has run.

**Left.** The spell of a summon that is itself gone still runs out by itself: nobody remembers whose it was.

**Needs** a peer rebuild.
