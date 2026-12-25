# 594: a relog while the Ring of Hircine worked left the character a werewolf for good

- **Where:** `openmw/files/data/scripts/mp/quests.lua` (`itemVarsTick`), `server/src/core/quests.ts`
  (`itemScriptVars`, `sendScriptsSync`), `PlayerDoc.itemVars`.
- **What:** the ring (the reward of Bloodmoon's main quest) makes its wearer a werewolf for six hours. Reload the
  page, lose the tab or crash in those hours, and the character never turns back. A wolf cannot open the pack,
  talk or sleep, and everyone attacks it.
- **Who:** anyone who owns the ring. **Severity:** high for that character, but rare: no werewolf shows in the
  live log of the last nine days.
- **Reproduce (before):** wear the ring, answer Yes, wait for the change, reload the page, let six hours pass.
- **Root cause:** only the ring's own script ends the form (`hircineringScript`: `usering` 5 to 9, `hourcheck`,
  `changetime`). A save game stores the locals of a carried item's script. Our record stored the form and
  `PCWerewolf`, but no item locals, so the new ring began at 0. The night scripts do not help: they act only at
  `PCWerewolf` 1, and the ring sets a lycanthrope to -2.
- **Other scripts with the same cause (read in the scripts, not played):** `clientScript` (Bolrin's client list)
  sets Audenian Valius's Hunger on its carrier and lowers his disposition by 30 again at every login; the one-use
  teleport amulets (`amuletDaedraScript`, `amuletTelFyrScript`) work again after a login.
- **Fix (OT3-1982):** every 5 s the client files the locals of each scripted item in the pack when one changed
  (`ItemScriptVars`). The server keeps them on the character and returns those of items still carried with
  `GlobalScriptsSync`. The client sets them as soon as the item is in the pack, before scripts run.
  - Nothing is filed before the login restore is complete, or while a script's question is on screen (finding 172).
  - After a dropped connection the running engine's values win. Another character on the same page starts at 0.
- **Not covered:** locals the engine sets itself (`OnPCEquip` and the like) are left out, so a vampire clan amulet
  that is worn still asks its question at each login. Two copies of one scripted item are not filed, because the
  record cannot tell them apart. A character already stuck as a wolf is not repaired.
- **Original behaviour kept:** the ring compares hours of the day, so a player away past the hour waits for the
  next day's.
- **Proof:** `server/test/itemscriptvars.test.ts` (3 tests, all failed first); Lua runner "finding 594" (the old
  code has none of it and stops the runner there). s1844 plays it and is unrun. Needs an engine rebake (client
  Lua) and a server rebuild.
