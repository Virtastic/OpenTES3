# 1242: the effect of a potion or spell made a moment ago was refused and not saved

- **Where:** `openmw/files/data/scripts/mp/global.lua` (`mpActiveSpellsOut`, `mpActivesSaveOut`),
  `openmw/files/data/scripts/mp/world.lua` (`whenRegistered`, `cancelWaiting`, `MP_RecordCreateAck`).
- **What:** a potion brewed or a spell made by a player gets its shared name from the server one round trip later. Drunk
  or cast before that, its effect was reported under the page's own local name, which the server does not know:
  - For the simulated body the effect was refused (`active_spell_unknown`, counted against the player) and never sent
    again: the body in the shared world ran without it until it ended. A brewed Fortify Health or Shield was on the
    player's screen, not in the fight.
  - In the character's record the effect was dropped (`active_save_dropped`) until the next save 10 s later. A page closed
    in between lost the rest of the effect.
- **Live:** no case in 400 h of the live log (neither line appears).
- **Reproduce:** Lua runner, "finding 1242". In the game: brew, close the menu and drink within one round trip.
- **Who:** anyone who uses a thing right after making it, sooner on a slow line. **Severity:** low (a short window, and no
  live case).
- **Fix:** such an effect waits for the server's answer and is then sent with the shared name, to the body and to the
  record at once. An effect that ended before the answer is not sent. A refused thing sends nothing.
- **Kept:** the other effects in the same report go out at once. A page closed before the server's answer still loses the
  effect: the server does not know the thing yet.
- **Proof:** Lua runner "finding 1242": 5 of its 10 checks failed before, all pass after. Not played in a browser. Engine
  rebake. OT3-2411.
