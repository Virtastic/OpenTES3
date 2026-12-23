# 2410: whoever gave away an Ordinator's helmet off their head was hunted for it for good

- **Where:** `openmw/files/data/scripts/mp/quests.lua` (`itemVarsTick`), `global.lua` (`MP_TradeApply`).
- **What:** the game keeps in a global whether you wear a uniform. Only the script on the piece says "no more", in the moment after it is taken
  off. A trade or a letter takes a worn piece straight out of the pack, and its script goes with it. The global stays at "worn", is saved with
  the character and comes back at every login.
- **What it does:** `WearingOrdinatorUni` (six Indoril pieces): the greeting of guards of the Temple and of the Hands of Almalexia starts a fight on sight.
  `WearingLegionUni` (five cuirasses, the Lord's Mail among them) and `TGglove` (the Bal Molagmer glove): people go on
  talking to you as if you wore it.
- **How to reproduce:** wear an Indoril helmet, give it to a friend in a trade without taking it off, talk to an Ordinator.
- **Who:** anybody who gives away the piece they wear. **Severity:** medium (guards attack without end; putting on such a piece again and
  taking it off by hand cures it, which nobody can guess). No quest is lost by itself.
- **Live:** yes, in 8093645c, by reading its code. Nobody is known to have it.
- **Fix (OT3-3348):** every five seconds the page looks at what is worn. If the global says 1 and no worn piece carries its script, it goes back
  to 0. That also cures characters who have it already. A piece that is worn says 1 again in the next frame.
- **Proof:** Lua runner, "finding 2410": the helmet leaves the head by a trade, the global is back at 0; the Legion cuirass still worn keeps its 1; it fails
  without the fix. The scripts and the greetings were read from the game's files. No game ran.
- **Needs:** engine rebuild (client Lua).
