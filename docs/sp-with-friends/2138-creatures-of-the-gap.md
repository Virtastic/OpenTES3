# 2138: what the page conjured while the simulator was away stood there as a statue when it came back

- **Where:** `scripts/mp/avatars.lua` (`localSummonsTick`, now `peerRulesTick`), `mwmp/puppets.cpp` (`localSpawnsEnabled`, `peerRulesBody`).
- **Who:** everybody in the world while the simulator restarts after a crash (867). **Severity:** medium (rare; can hold up a quest).
- **Ticket:** OT3-3263.

## What a player sees

They walk on while the simulator is away, meet a cliff racer or a rat, call up a scamp, or a quest places a hunter. The simulator comes back. The
creature stands still, nothing can hurt it, no friend sees it, and the simulator's own one may stand beside it. A called-up creature goes when its spell ends;
one of a constant spell, and everything else, stays until the page is loaded again. A `skaal_hunter` of that kind can no longer be killed: `huntercount` never comes to
zero, and BM_Ceremony2 does not go on. That is what 889 had mended, on the server; but the page never asked it.

## Cause

One switch answered two questions: may this page make creatures, and does it rule the player's own body (falls, breath, bars). With the simulator away
the second has to be yes, and the first went with it. The lists of wild creatures, `PlaceAtPC`, a disturbed sleep and a summon each made a creature here. When the simulator
is back, everybody in the cell becomes its copy, and for these no word ever comes.

## Fix

Two answers. The page rules its body as before. It makes no creature, ever, as with the simulator there: what a script or a disturbed sleep asks for goes to the
server and waits there (889), the wild ones are the simulator's, and a summon comes with the rest of its time when the page says its magic again
(`MP_ResyncActive`). Until then a summon in the gap shows none; the one it used to show could hurt nobody.

## Proof

Lua runner, "finding 2138"; `spawnaskoutage889.test.ts` and `outageplacement889.test.ts` (the asks that wait); the syntax gate; results on the ticket. Found by
reading, **not played**; s2032 has a crash in the middle of the hunt. Needs an engine rebake, and the simulator's image with the same scripts. The live build of 9 December has the fault.

- **How long the gap is** (worked out, not measured on the live server): 5 to 8 s after a crash of a simulator that had been up for more than 6 minutes, with 867; about 20 s if it was younger or on a build without 867 (two harness runs: 19.6 and 19.8 s); 30 to 300 s and more when it dies again and again. There is no shortest gap for this fault.
- **State:** written on 23 December (0e3f59177), held back until after the release, brought over in January. 889 had mended its own half meanwhile (what a script places); this is the rest: wild ones, a disturbed sleep, summons.
