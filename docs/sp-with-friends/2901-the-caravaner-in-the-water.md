# 2901: the caravaner of Seyda Neen stood in the water and never came back

- **Where:** `openmw/files/data/scripts/mp/placeheal.lua` `fallen`, `openmw/files/data/scripts/mp/actors.lua` (`grantPose`, `placeHealOne`, the turn
  at the start of a talk).
- **What:** a player saw Darvame Hleran in the water beside her silt strider on 25 December. She is told to stay on one spot, has no
  script, and no line of the game sends her anywhere.
- **Why she did not come back:** the simulator puts a person who fell off the spot back on it (finding 520, OT3-890), but only one within 96 units
  sideways of it. Her platform's nearest edge is about 100 units away and below it the ground runs into the water, so whoever leaves that platform is
  always too far. In shallow water she does not even swim, which that check asked for as well. The record of the cell kept her place in the water, and every
  later start of the simulator put her there again.
- **Why she went down:** not known. No log kept has the moment. Two ways are in the code:
  - a fight: struck or called to a crime she goes after the culprit, and the order to walk back is lost when the cell is let go;
  - the turn toward whoever talks to her set her down anew on "the ground", which is what lies under the middle of the body. It drops whoever
    stands on an edge. On her own spot the platform is whole under her, so it takes a step aside first.
- **Who is affected:** the people who stand still beside an edge: about half of the 60 checked outdoors, most caravaners and shipmasters among them.
- **How to reproduce:** s2493. Severity: high for whoever wants to travel: she cannot be reached, for everybody and for good.
- **Fix (OT3-3826):**
  - who is told to stay on one spot outdoors, has no script and was sent nowhere, is put back from up to 1,024 units away when at rest 150 or
    more below the spot, or 64 below it in the water, at two looks two seconds apart (`mp.keepsSpot` asks the engine). Nobody who
    walks, follows or fights is touched; a walk home on foot goes on.
  - the same rule judges the cell's record, so a new start of the simulator puts her on her spot.
  - the turn at the start of a talk only turns.
- **On the players' screens:** a page shows her where the simulator has her; a step of that size is a jump there, by reading (`puppet.lua`). No fault found there.
- **Proof:** the Lua runner, "finding 2901": 6 checks red without the fix. The scenario s2493 is written, not played.
- **What would tell the cause:** the simulator's line "fell off its spot ... last mp move" of the first fall. With the fix it is written for these people too.
- **Ships with:** a build of the simulator (C++ and Lua). Without the new engine call the old rule stays. The live version (update 1, 25 December) has the fault.
- **One player's own copy** (after a fight, say) of such a person has no spot of its own; it is now put back on the spot of the one it stands
  for, by the same rule (`placeHealOne`; the second reader's remark). Lua runner: red before. Any other copy stays where its player's quest or fight has it.
- **Seen, 26 December:** in the January test build the silt strider of Seyda Neen stands whole in the picture, on high and low (WebGPU), and she is on her platform (s2165).
- Whoever talks to somebody who has fallen sees them go back to their spot.
