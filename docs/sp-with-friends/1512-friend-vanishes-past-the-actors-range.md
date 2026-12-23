# 1512: a friend vanished 51 m away on the low setting (102 m on the others)

- **Where:** `mwmechanics/actors.cpp` `Actors::updateVisibility`.
- **What the player sees:** across open land a friend fades out and is gone, though the land and houses around them are drawn.
  The distance is the setting "actors processing range": 7,168 units on mid and high; on low the page asks for 3,072 and the engine
  takes 3,584, its lowest. The fade is the last tenth.
- **Who:** everyone who plays with a friend outdoors. **Severity:** medium.
- **Root cause (read):** a friend's body is meant to be exempt from that range (backlog 348, finding 522). `Actors::update` does
  exempt it, and animates it at any distance, but the last thing it calls for each actor, `updateVisibility`, measured the
  distance again without the exemption and hid the body.
- **Fix (OT3-2725, engine rebake and page):** past the range a few other players are drawn as far as the land is, and fade in its
  last tenth. Not everybody: 100 people can stand in the loaded cells, and drawing is most of a frame on the low setting.
  - Places: 8 on low, 24 on mid and on an integrated GPU, all on high (`[Game] far players`, written by the page).
  - Who gets them (`mwmp/farplayers.hpp`, chosen once a frame): members of the own party first, then the nearest. Who has a place
    counts as a tenth nearer, so two people do not take it from each other in turns.
  - Where the land ends: the live view distance, which the page lowers by itself on a slow machine. The party neither is drawn past it.
  - Everybody else, NPCs and creatures are as before. The far bodies were already being animated; only drawing them is new.
- **What stays as it was:** a friend under Invisibility or Chameleon (the distance can only take away from what the spell leaves), a
  dead one (drawn like a living one, and takes a place), and one the game has taken out of the world (no body to draw).
  Who has no place is hidden as before and has no size; the guards of [1511](1511-blood-of-a-hidden-friend-froze-the-page.md) are for them.
- **Known:** somebody past the range who loses their place, or gets one, goes or comes at once, without a fade.
- **Proof:** `farcreatures.test.ts` with `mwmp/test/farplayers_test.cpp` (the choice, compiled and run on the host) and the source
  rules. Not seen in a browser yet, and the cost of the 8 bodies on low is not measured: two players, one with `?tier=low`, 5,000 units
  apart outdoors.
