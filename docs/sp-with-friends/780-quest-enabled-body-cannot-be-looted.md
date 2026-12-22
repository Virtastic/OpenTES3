# 780: the body of an actor a quest brought in could not be looted by whoever killed it

**Where:** `server/src/core/worldstate.ts` (`actorDeath`, `seedCopyCorpse`, `containerOpen`, `forkCorpseOf`),
`openmw/files/data/scripts/mp/objects.lua` (`MP_ContainerSeedAsk`, on the sim peer). Plane OT3-2085.

**What a player sees.** They kill Almalexia in the Clockwork City. Her body lies there, and opening it gives nothing the
server knows of: every take is refused. She carries Barilzar's Mazed Band, and in Sotha Sil the band is the only way out
(teleporting is off there and no door leads out). They can leave only by dying or with /stuck.

**Who is affected:** everyone, alone or in a party. The retail files have about 80 hostile actors that a script
enables, and all of them had the same bare body: Hircine's aspects, the draugr, spriggans and hunters of Solstheim, the
Raven Rock miners, Dagoth Gares, the Velas manor daedra, the fabricants in Plaza Brindisi Dorom. Items on the quest item
list were already paid at the death. Everything else was lost. High for Almalexia, medium for the rest.

**How to reproduce.** Kill an actor that a quest enabled, then open the body.

**Cause.** Such an actor is not a private copy (a fork), and it is not the shared world's either: only some characters'
worlds hold it. Its death is written as each killer's own `dead` fact, and the sim peer stands its one object up again
for the next character. That fact also takes the body out of the killers' world, so the server dropped each open
(absent_in_phase). Finding 069 had solved this for forks only.

**Fix.** At the death, before the sim peer is told to stand the actor up, the server asks it what is on the body. The
answer is a row only the killers can open, each with their own copy, as for a fork. A body a script enables is still
there at every later visit (finding 071), so its loot is kept for 14 days; a fork's body, which goes at the next load of
the cell, keeps its 6 hours. An answer that comes too late never becomes the shared contents.

**Proof.** Five "finding 780" cases in `server/test/phasecopyloot.test.ts` (the killer, two friends, no answer, the next
day) and one in the Lua runner (the peer answers at once). The killer's case failed before. Not played in a harness.

**Needs:** a peer (tier2) rebuild. The Lua change runs on the peer only.
