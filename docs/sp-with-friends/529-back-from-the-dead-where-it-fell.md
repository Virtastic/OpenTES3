# 529: an NPC or creature the world brings back stood up where it had been killed

- **Where:** `openmw/files/data/scripts/mp/actors.lua` (`reviveLocal`, new `riseAtHome`) on the sim peer.
- **What:** in the game a body that respawns is put back at its own place (`Npc::respawn`, "Reset to original position"). Most
  deaths here are forgotten by the server (2 or 72 hours of game time, sooner in a busy cell), and its order only stood the
  body up where it lay.
  - Enemies are killed where players draw them to. So a cave's bandits came back at its entrance, and a trader's guard
    down the road. With an AI that still knew the way they walked home, if there was a way. After a restart of the
    simulator (every deploy) they did not know it any more, and the place of the kill became the place they wander around.
  - One that fell off a bridge or into a harbour stayed there.
- **Live, nine days:** 12 bodies stood up this way. Five were Tarhiel, each time alive at the foot of his fall for 2 to 4
  seconds, until the check for fallen NPCs (OT3-890) put him back on his spot in the sky.
- **Who:** everybody who comes to a place where somebody fought before them. **Severity:** medium, and it grows with the number
  of players.
- **Fix:** once the body lives again it is placed as the content files have it, with its facing, and wanders around that place.
  Not one that its own script stands up (a spriggan rises where it lies), nor one a quest took to another interior
  or more than 8,192 units away, nor a body without a place (a summon).
- **Proof:** Lua runner, "finding 529": the real `actors.lua` through grant, revive and answer; 3 of its 8 checks failed before.
  Not run in an engine: s2116, unrun.
- **Tarhiel otherwise:** each character finds his body, his journal and the three scrolls (two players took theirs from one body,
  live). The fall itself happens once in 72 hours of game time, for whoever is near: OT3-2422.
- **Needs:** peer rebuild (its Lua). OT3-2419.
