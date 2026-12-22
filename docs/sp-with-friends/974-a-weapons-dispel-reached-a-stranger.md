# 974: a weapon's Dispel still reached a stranger

**Where:** `openmw/apps/openmw/mwmp/playersides.hpp` (`magicRefused`), `mwmechanics/spelleffects.cpp`. Plane OT3-2345.

**What a player sees.** Somebody strikes an enemy beside you with a weapon whose enchantment dispels in an area. Your spells, the
Levitate you fly by and your summons are gone. With an area Levitate of one point you crawl.

**Who is affected:** everybody near somebody with such a weapon. The games have none with an area, an enchanter can make one. Low.

**Cause.** The game's data does not call Dispel and Levitate harmful, so the engine's rule of finding 962 let them pass. Finding 965
refused them only when they were cast by hand.

**Fix.** The rule now names them: between two sides that may not fight, all harm is refused, and Dispel and Levitate too
unless the two are in one party. That is the line the server draws for a spell cast by hand.

**Proof.** `server/test/friendlymatrix.test.ts` failed first: the rule compiled from the header for every attacker and target, and a
source check that every effect is asked about. The C++ passes the syntax check. No scenario has run.

**Needs** a peer rebuild.
