# 972: your summon's area spell hit everybody's townsman

**Where:** `openmw/apps/openmw/mwmechanics/spelleffects.cpp` (`applyProtections`), `mwmechanics/actorutil.cpp`,
`mwmp/playersides.hpp` (`strayMagicSpares`). Plane OT3-2343.

**What a player sees.** Your summon or companion throws an area spell at a bandit beside a merchant. The merchant everybody
in the world shares is burned with him, turns on you, and you have a bounty. If the merchant dies, he is dead for everybody.

**Who is affected:** everybody who fights near peaceful people with a creature or companion that casts area spells. High.

**Cause.** A player's own area spell on a peaceful person opens a private fight with a copy (findings 269 and 966). A creature
cannot open one, and its blast asked nobody: the engine gave it to every actor in the radius.

**Fix.** On the sim peer, harmful magic of a player's summon, companion or commanded creature leaves a peaceful actor alone
(placed by the game, alive, not hostile by default) as long as that actor fights nobody on the player's side. Guards are
covered too. Whoever attacks you is hit as before, and so are the copies in a private fight. The magic of an enemy, a trap or
the player is unchanged. In single player nothing changes.

**Proof.** `server/test/friendlymatrix.test.ts` failed first: the rule compiled from the header for every attacker and target,
fighting or not, and a source check that the engine asks before a hit, a crime or a Reflect. The C++ passes the syntax
check. No scenario has run.

**Needs** a peer rebuild.
