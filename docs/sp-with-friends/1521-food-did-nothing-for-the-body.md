# 1521: what you ate worked on your screen and mostly did nothing for the body that walks and fights

- **Where:** `openmw/apps/openmw/mwlua/magicbindings.cpp` (`activeSpells:add` with an ingredient).
- **What:** whether an eaten ingredient does anything is a roll against Alchemy, Intelligence and Luck: about one in six for
  a beginner. The player's own engine rolled and told the simulator "this one worked, this strong". The simulator's
  `activeSpells:add` rolled for it again, so five of six meals that had worked did nothing on the body:
  - saltrice, kwama eggs, crab meat, hackle-lo and nine more restore fatigue. Fatigue is the body's to say, so the bar went
    up on the screen and the next report took it back;
  - Violet Coprinus is Water Walking and Luminous Russula Water Breathing: the player stood on the water, the body sank or
    held its breath; a friend saw the player wade;
  - the 13 ingredients that fortify an attribute and the harmful ones (a drain on the sheet, none on the body) likewise.
- **And at a login:** an effect of a meal that was still running was rolled for again, and mostly gone.
- **Reproduce:** a new character, Violet Coprinus until one works, walk out on the water.
- **Who:** everybody who eats, beginners most: at a chance of 100 or more nothing was wrong. **Severity:** medium.
- **Fix (OT3-2709):** an add that brings the rolled sizes (`magnitudes`, as every copy of a player's effects does) takes
  the ingredient as eaten: no second roll, the told strength, at most what this body could have rolled
  (`mwmp/toldmeal.hpp`). The length is not on the wire: the copy gets the longest a meal of that strength lasts, and the
  player's own end takes it off, as before. Eating itself rolls as in the original.
- **Before:** finding 1370 had noted the second roll and left it, as a matter of size only. It was mostly a matter of nothing.
- **Left as it is:** a meal running at the moment of a logout can last some seconds longer after the login (at most a quarter
  of the eater's chance, in seconds).
- **Proof:** `server/test/mealtold1521.test.ts` compiles the rule against every meal the original formula can give; the wiring
  check failed on the old call. Syntax gate ok. Engine rebake and peer rebuild. No game has run.
