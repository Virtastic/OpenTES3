# 809: the amulet of Magas Volar was spent after a death in there

- **Where:** `openmw/files/data/scripts/mp/global.lua` (`kit.amuletAgain`, called by `kit.orderedMove`).
- **What:** the amulet takes a player to Lord Dregas Volar, once. If he killed them, they came back in a town, still
  wearing the amulet, and it said nothing any more. No door leads to Magas Volar, so the Daedric Crescent was out of
  reach. Only a relog brought the amulet back, because the mark is not saved, and nothing told the player so.
- **Cause:** the amulet's script marks itself used at the trip. The single-player game undoes that by loading a save.
- **Live:** no case seen. Finding 692 left it open.
- **Reproduce:** Lua runner, "finding 809".
- **Who:** anyone who loses that fight, or uses `/stuck` in there. **Severity:** medium.
- **Fix:** when the server moves a player out of Magas Volar (a respawn, `/stuck`, staff), the amulet in their pack asks
  again when they put it on.
- **Kept:** his death still takes the amulet and gives the Crescent. A Recall out leaves it spent, as in the original.
- **Proof:** Lua runner "finding 809": failed before, passes after. Not played in a browser. Engine rebake. OT3-2174.
