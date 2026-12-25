# 1910: Whoever stood still when you came into view faced north, upright and with empty hands

- **Where:** `openmw/files/data/scripts/mp/global.lua` (`lastPose`, `spawnPuppet`), `puppet.lua` (`MP_Pose`, `onActive`, the parking in `onUpdate`).
- **What:** you come through a door or into a square where people stand about. Each of them was drawn facing north, standing upright and with the weapon
  put away, whatever they really did, and stayed so until they moved or turned.
- **Reproduce:** A draws a sword, sneaks, turns to a wall and lets go of the keys. B comes into the room.
- **Who:** everybody who meets somebody who stands: people in a menu, in a talk, at the keyboard, away. **Severity:** high (looks only).
- **Live:** yes, in the build that is live (8093645c), by reading its code.
- **Root cause:** a page sends its pose when it changes, and the server passes each on once. The first one reached a new arrival before the body
  was there. It was dropped twice over: a body that is not in the scene yet takes no poses (OT3-840), and since finding 927 the body
  is made later than the pose, when its files are here. Only the place of the last pose was kept, and a player's snap gives no heading either.
  An NPC's holder streams on, so NPCs did not show it.
- **And while a place still loads** (frames of more than a second): a copy that had arrived was parked before it was given its weapon, its look up or down, and
  (a player's) its heading. Townspeople too, the weapon only.
- **Fix:** the whole last pose is kept. The body is made facing the right way, and when it comes into the scene it asks for that pose
  and gets it: heading, look, sneaking, what is in the hands. Not what belongs to the moment (a jump, a blow, a run). The parked copy
  takes heading and posture as the walking one does.
- **Proof:** Lua runner, `otherplayers.lua`, the checks "1910" (five failed before). Not seen in a running game.
- **Needs:** engine rebuild (client Lua). **Ticket:** OT3-2987.
