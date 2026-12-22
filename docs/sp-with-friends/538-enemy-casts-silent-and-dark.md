# 538: an enemy mage casts in silence, with no glow, and always as if on themselves

- **Where:** any fight with an NPC or a creature that casts. Alone or with friends.
- **What:** on the player's screen the enemy makes the gesture for a spell on oneself whatever they cast, with no cast sound and no casting glow. A creature that has no such gesture (a flame atronach) does nothing visible at all.
- **Who is affected:** every player on the shared world.
- **Severity:** medium. With finding 537 it means a mage's attack gave no warning of any kind.
- **Ticket:** OT3-2041. This is what finding 534 left open.

## Root cause

An enemy casts on the sim peer. The player's puppet of it knew only the use bit of the pose, which does not name the spell, so `puppet.lua` `showSwing` played the self gesture and nothing else. The message that names the spell and brings the sound and the glow (`CombatCast`) exists for players only.

## Fix

- The sim peer notes each spell an NPC or creature starts (`character.cpp`), and sends it by name as `ActorCast`, the same way as finding 537's shots.
- The server takes it from the sim peer only, rebuilds it and relays it to the players who hear the cell.
- The puppet shows it as it shows a friend's cast: the gesture for self, touch or target, the school's cast sound and the casting glow. A creature with no casting gesture uses one of its attacks, as its own engine does.
- The use bit no longer plays a cast.

## Proof

- Lua runner, on the real `combat.lua`, `actors.lua` and `puppet.lua`: the mage's spell goes out by name and an avatar's does not; the puppet makes the target gesture once; an atronach casts with an attack. The sending check and both puppet checks failed on the old scripts.
- `server/test/actorshot.test.ts`, against a running server: both players near the mage hear the cast, and a player cannot send one.
- The hook in the engine is checked by the syntax gate only.
- **Not run in the game**, and found by reading: no player reported it.
- Needs a peer rebuild, an engine rebake and the server, together: a new client with an old peer shows no enemy gesture.

## Left

- The glow around the hands (`VFX_Hands`) is not shown, for a friend or an enemy.
- An enemy that uses an enchanted item or a scroll shows no gesture, which is right, but also no sound or glow.
