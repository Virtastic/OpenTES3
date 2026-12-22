# 728: the blood moon was white again after every login

- **Where:** `openmw/files/data/scripts/mp/quests.lua` (`restoreScriptVars`); retail global script `bloodmoonScript`;
  the colour is `SkyManager::setMoonColour` (`openmw/apps/openmw/mwrender/sky.cpp`).
- **What:** once a player has done one of the two `BM_FrostGiant` quests (stage 70) the moon turns red and stays red until
  the Hunt is over (`BM_WildHunt` 100). After a login or a page reload in between it was white for good.
- **How to reproduce:** `BM_FrostGiant1` 70, look at the moon at night, reload the page, look again.
- **Who:** everybody in that part of Bloodmoon's main quest, alone or with friends. **Severity:** low (looks only).
- **Root cause:** the script calls `TurnMoonRed` once and notes it in its local `doOnce`. Locals of global scripts are kept
  per character and handed back at login; the colour is kept by nobody, and a new page starts with a white moon. With
  `doOnce` back at 1 the script never paints it again.
- **Fix (OT3-2338):** a saved `doOnce` of 1 is handed back as 0, so the script reads the journal and turns the moon red
  again. 2 ("it is over") is handed back as it is.
- **With a friend:** the journal is the character's own and the sky is each player's own page, so a friend who is not that
  far sees a white moon. That is meant.
- **Proof:** Lua runner, "finding 728 quests.lua": red before, 1 failed without the fix; 5631 passed, 0 failed with it. Not
  played; no browser run.
- **Needs:** an engine rebake (client Lua).
