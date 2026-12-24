# 1616: A player's summon or hireling killed a guild guide, a trainer or a merchant for everybody

- **Where:** `openmw/files/data/scripts/mp/companion.lua` (the on-hit handler), `combat.lua` (`onForkHit`),
  `openmw/apps/openmw/mwmechanics/spellcasting.cpp` (`CastSpell::inflict`), `actorutil.cpp` (`creatureForksFor`).
- **What:** a player's own blow at somebody peaceful opens a private fight, and nobody else loses that person. When they had attacked the
  player first, the player's summon, hireling or commanded creature struck back too, and its blow asked nobody. It landed on the body everybody shares.
- **What it cost:** the person lay dead for every player: up to 72 game hours when no quest names them, 2 when one does. In the retail files
  466 of the 604 people who sell, teach, repair or carry travellers, and who live in peace, are named by no quest table. Four guild guides are among them:
  Masalinie Merian, Iniel, Flacassia Fauseius and Emelia Duronia.
- **Who:** every stranger who came after. **Severity:** high (a career's services gone for all).
- **How it was found:** by reading, for "one of ten strangers kills the steward". Finding 972 spares the bystanders of such a fight, not the one who fights.
  Not seen in a run.
- **Fix:** a blow or a harmful spell of a player's creature at such a person asks for the private fight of its master. It is never the master's assault
  (as in the original), and `OnPCHitMe` is not set by it. If the server makes no copy, the blow lands as before.
- **Mended with 1617, before any build:** an enchanted weapon of the creature asked for the fight a moment before its blow did, and the blow's damage was
  lost. It now waits for the blow. Found by the reviewer of the first fix, by reading.
- **As before:** creatures and enemies who attack on sight, people the game puts there anew, other players' companions (finding 963), creatures that serve nobody.
- **Proof:** the Lua runner's "finding 1616" checks (fail without the fix), `server/test/friendlymatrix.test.ts` (the rule compiled and asked for every
  pair; where the engine asks it is read in the source only). Played once: s2200 on 60271e3a (23 December), its part 1616 PASS.
- **Needs:** peer rebuild (C++ and Lua), server; the same Lua is in the engine image. **Ticket:** OT3-2811.
