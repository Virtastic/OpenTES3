# 1451: a glove a friend had laid down said that I was not wearing mine

- **Where:** `openmw/apps/openmw/engine.cpp` (`executeLocalScripts`), `mwmp/itemscript.hpp` (`sWornMarks`). What finding 533 had left open.
- **What the player notices:** two friends in the Thieves Guild do the Bal Molagmer jobs. One lays their glove on the ground, or into a chest in the
  same room. The other wears theirs, and people talk as if they did not. The same with the Redoran helm for the job in the
  council hall, and with a second one in one's own pack.
- **Who:** two friends on one of these jobs in the same place. Whether it happens depends on the order in which the things reached the page.
  **Severity:** low: pick the other one up and carry it away.
- **Root cause:** these scripts say "worn" or "not worn" anew in every frame, into one variable. The original has one of each, so nobody else's
  could say "not worn". 533 silenced those another player carries, not those that lie about.
- **Fix (OT3-2710):** on a player's page such a script keeps still on a thing that is not worn while the player wears one of the same mark. Nobody wearing
  one: it runs as before. Five marks, read from the retail files: both Wraithguards, the glove, the helm, Therana's skirt, and
  Trueflame, whose script takes the blade's light away. Wraithguard and Trueflame cannot be laid down for others at all; they are in for one's own chest.
- **Proof:** `frienditemscript.test.ts`: the rule compiled on the host, the fault without it, and that the retail scripts of this kind are exactly
  those. Not played.
- **Needs:** an engine rebake (C++; the simulator is not touched).
- **Cost:** once a frame the page looks at what the player wears; with nothing of that kind on, no script is asked anything more.
