# 537: an enemy's arrows, bolts, darts and spell bolts are invisible

- **Where:** any fight with an archer, a crossbowman, a knife or dart thrower, or a mage or creature that casts at range. Alone or with friends.
- **What:** the enemy draws the bow or raises their hands and nothing leaves them. The player is hit out of nowhere and cannot see a shot coming, sidestep it, or tell who fired.
- **Who is affected:** every player on the shared world.
- **Severity:** high. It is in every ranged fight.
- **Ticket:** OT3-2024

## Root cause

NPCs and creatures shoot on the sim peer only. On a client the enemy is a puppet: its bow animation plays, and the engine drops the arrow at the release key (`character.cpp`, "a puppet whose hit was cancelled drops the glued arrow").

OT3-517 made shots visible, but for players only, at three places:

- `projectilemanager.cpp` noted a launch only on a client, and only the local player's;
- the server drops a `CombatProjectile` that comes from the peer;
- `mp.launchCosmeticProjectile` refused any body that is not a player's.

## Fix

- The sim peer notes the launches of its NPCs and creatures, with who shot. An avatar's are left out, because its owner's client already sends them.
- `actors.lua` `noteShot` sends each as `ActorProjectile`, under the actor's own address. A private copy's shot goes to its own phase only.
- The server takes it from the sim peer only, rebuilds it, bounds it as it does a player's shot, and relays it to the players who hear the cell.
- Each client flies a cosmetic copy from its puppet of the shooter. A cosmetic shot never hits, applies an effect or wakes a script; the hit is still the peer's alone. A spell bolt shows its burst where it lands.

## Proof

- Lua runner, on the real `combat.lua` and `actors.lua`: an archer's arrow, a mage's bolt and a private copy's knife go out under the right names; an avatar's shot does not; the viewer flies the shot from the enemy's copy. The sending checks failed on the old scripts.
- `server/test/actorshot.test.ts`, against a running server: both players near the archer get both shots, malformed ones are refused, and a player cannot send one. It failed on the old server.
- The engine side is checked by its source and by the syntax gate only.
- Scenario `s1782` (a skeleton archer shoots at a player) is written and has not been run.
- **Not run in the game**, and found by reading: no player reported it.
- Needs all three: peer rebuild, engine rebake, server. An older client ignores the new message.

## Left

- A mage's raised-hand gesture is still the one for a spell on oneself (finding 534).
- A shot is shown from where the peer launched it, while the puppet is drawn a moment behind, so on a running archer the arrow can leave slightly ahead of the bow.
