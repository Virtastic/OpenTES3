# 966: the blast of your enchanted weapon hit everybody's townsman

**Where:** `openmw/apps/openmw/mwmechanics/spellcasting.cpp` (`explodeSpell`, `cast(item)`), `scripts/mp/combat.lua`
(`onHeldStrike`). Plane OT3-2259.

**What a player sees.** You fight a bandit beside a merchant with a weapon whose enchantment bursts (the staff of
Trebonius, a Bloom weapon, a poisoned arrow of Solstheim, or one you made yourself). The merchant everybody in the world
shares is burned, turns on you, and you have a bounty. For everybody else the merchant is hurt and fighting. The other way
round, hit a peaceful somebody with such a weapon and there was no blast at all: only the one you struck felt it.

**Who is affected:** 12 on-strike enchantments of the three games have an area, and an enchanter can make more. Medium.

**Cause.** A player's blow or spell on a peaceful, unique person opens a private fight with a copy; the shared one is left
alone. The blast of an on-strike enchantment never asked: the sim peer's engine put it on every actor in the radius. And
since finding 532 the strike itself waits for that verdict, but the function that waits returned before the blast.

**Fix.** Whoever stands in the blast is asked about like whoever was struck: a peaceful unique actor's share is recorded
(`mwmp/strikehold.hpp`, as in 532) and the scripts treat it as an area spell of that player: a private fight opens and
the blast lands on the copy. It lands on the shared one only when it does not harm, or when there is nothing to fork. A
strike that waits now has its blast. Bandits, guards and creatures that attack on sight take it at once, as before.

**Proof.** Lua runner, "finding 966" (two checks failed first). `server/test/friendlymatrix.test.ts` and
`strikehold.test.ts` check in the source that the engine asks. The C++ passes the syntax check. No scenario has run.

**Left.** An area spell cast by a summon or a companion of yours still lands on a shared townsman near its target.

**Needs** a peer rebuild.
