# 1705: in a crowd the names went to the people behind the camera, and those in front had none

- **Where:** `openmw/files/data/scripts/mp/nameplates.lua` (`M.select`, `refresh`).
- **What:** at most 20 names are drawn. They went to the 20 nearest people in any direction. With more than 20 people
  around, those behind and beside the camera held the places and drew nothing, so the people the player looked at had no
  names. A party member or a friend was dropped like anybody else: behind 20 nearer strangers, or by the limit of three
  names stacked on one spot.
- **How to reproduce:** stand in a market with 200 people, most of them behind you. In the test 180 people behind and beside
  the camera are nearer than the 20 in front: none of the 20 had a name.
- **Who:** everybody where more than 20 players stand within 3,500 units. The live world's limit is 256.
- **Severity:** medium: you cannot find your own people in a crowd. Nothing is lost.
- **Root cause:** the choice was made by distance alone, before anything knew what is on the screen.
- **Fix (OT3-2786):** with more people than names, those in the picture (and a tenth of the screen beside it) come first. Among
  them: somebody down, then the party, then friends, then the nearest. The same order decides who keeps their spot when names
  overlap. With 20 people or fewer nobody is tested for being on the screen. The limit of 20 and the look are unchanged.
- **Left:** a person behind a wall still holds a place, and so does one who sneaks or is invisible.
- **Proof:** Lua runner ("a crowd: ..."; three of its checks failed before). Not seen in a running game with 200 people.
- **Ships with:** the engine image (client Lua). The live build 8093645c has the fault.
