# 1391: with script classes off, Hircine, the wounded bear and the statues of the maze forgot everything at logout

- **Where:** `server/src/server.ts` (`ownLocalScripts`), `server/src/core/content-table.ts` (`scriptsToKeep`).
- **What the player sees**, with `[sharing] scriptClasses` off, as live today:
  - after a reload during Hircine's opening speech he never speaks again, and the player is held in the glacier (131);
  - the friend credited with `BM_Beasts` 30 cannot take the arrow out of the bear (787, 1270);
  - the statues of the maze stand again and can let out another werewolf (887);
  - Maryn's chest fills again (1390), and so may the rings of Ulfgar and of the Glenmoril raven's cave be placed again.
- **Root cause:** with the switch off the page files only the variables of scripts the server names. That was the config's
  list and, since finding 1280, the scripts that note the day.
- **Who:** everybody on those quests while the switch is off. **Severity:** high.
- **Fix:** the server also names, from the tables, each `client`-class script on an object that hides it once, that would hand
  a thing out again if it forgot, or that holds a variable which a quest stage hands on to a friend.
- **In the retail game that adds:**
  - hides once: `hircine1Script`, `werestatue1Script`, `werestatue2Script`, `lorkhanHeart`, `puzzlecanal`, `prisonerScript`,
    `karrodGuardScript`, `rockslide`, `therdonScript`, `weatherPowerScript`, `forcefieldScript`;
  - hands out: `ColonyChestMaryn`, `GlenmorilRavenCave`, `ulfgarGhostScript`;
  - handed on: `beastbearScript`, `daedraBoethiah2`, `powerboxScript`, `redoranCouncilor`, `Sotha_SothaSil`, `spuriousScript`.
- **Kept:** the config's own list still counts. With the switch on nothing changes: every such script is filed there.
- **Proof:** `fromzero1390.test.ts` ("finding 1391", and the retail files name each script) and the Lua runner's "finding 1391":
  for each of the four scripts, not filed when it is not named, filed when it is, known after a login. Not played.
- **Needs:** a peer rebuild (tables, server). Plane OT3-2552.
