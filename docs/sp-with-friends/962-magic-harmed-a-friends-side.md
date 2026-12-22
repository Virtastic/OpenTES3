# 962: the blast of an enchanted weapon or a summon's spell harmed friends, strangers and their creatures

**Where:** `mwmechanics/spelleffects.cpp` (`applyProtections`), on the sim peer. Plane OT3-2156.

**What a player sees.** You fight beside a friend whose blade explodes on a hit, or whose summoned creature or companion
casts a spell with an area. You lose a little health and stagger at each blast. Your own summon or hireling takes all of
it and can die. A stranger can do the same to you on purpose, by striking something next to you.

**Who is affected:** anybody near another player's area magic (12 of the 171 on-strike enchantments in the retail files
have an area, and any made at an enchanter). High for companions, low for players.

**Cause.** Whether one player may hurt another is asked by the struck body's script, for blows. Magic does not go through
it. A player's body took such an effect off again a frame later, after one frame of damage and the stagger. A summon or a
companion had no such check at all. The same was true of a harmful spell cast straight at another player's summon.

**Fix.** Every effect passes one gate in the engine before it first acts. A harmful one between two players' sides that may
not fight is dropped there: no damage, no stagger, no cry, no fight, no crime. It is dropped before Reflect and Spell
Absorption, so it is not sent back either and gives no magicka. Duels, two flagged players and the Arena are as before.
Harm between a player's side and the world is as before.

**Proof.** `server/test/friendlymatrix.test.ts`: the rule for all pairs, compiled on the host, and the place and order of
the gate (failed first). Syntax gate ok. Found by reading; not seen in the live log, which does not record it. No scenario
has run.

**Needs** a peer rebuild.
