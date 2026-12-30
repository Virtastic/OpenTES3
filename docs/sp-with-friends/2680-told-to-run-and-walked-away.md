# 2680: Baslod shot at the factor of Raven Rock and strolled away

- **Where:** `openmw/apps/openmw/mwscript/aiextensions.cpp` (`noteAiEffect`), `openmw/files/data/scripts/mp/scriptorders.lua`, `objects.lua` (`effectArgs`).
- **What:** `ForceRun` of a quest script stayed on the page that ran the script. The walk went to the simulator as an order, the running did not, and the body there walked. It is the
  other half of finding [2062](2062-told-to-sneak-and-walked-upright.md), which carries `ForceSneak` and left `ForceRun` out. The table of finding [177](177-npc-drop-puppet-only.md)
  had both as known and left.
- **Who:** one person in one script of the three games: Baslod in `ColonyAssassin`, on both sides of the colony's quarrel (`CO_12` and `CO_12a`). He is to flee some 2000 units from
  Falco's tower, and the guards are set on him two seconds later. Alone and with friends.
- **Severity:** low. Both quests go on: they wait for his death or for his two helpers', not for his speed. He is caught sooner than in the original.
- **Live:** yes, in 40fbfa0f6, by reading.
- **How to see it:** Raven Rock, `CO_12a` 20: draw Carnius's bow on the rug in Falco's tower. Baslod shoots, stops, and leaves at a walk.
- **Fix:** the order for a walk says whether it is a running one (`run`), and the simulator puts it on the body before he sets out. His next walk by a script that is not one ends it. A fight
  leaves it alone, as in the original, where only `ClearForceRun` ends it. The other pages need no word of their own: they take the gait from the speed.
- **What stays:** a line of dialogue that says `ForceRun` while script classes are off. No line in the three games does.
- **Proof:** Lua runner, the checks "finding 2680"; `server/test/scriptorders.test.ts`, "finding 2680". Written, not run. Not seen in a running game.
- **Needs:** engine rebake, peer image, server. **Ticket:** OT3-3585.
