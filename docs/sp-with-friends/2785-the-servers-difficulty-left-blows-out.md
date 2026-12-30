# 2785: the server's difficulty counted for spells, not for blows and arrows

- **Where:** `openmw/files/data-mw/scripts/omw/combat/local.lua` `adjustDamageForDifficulty` (and its copy in `fsroot/resources/vfs-mw`),
  `openmw/apps/openmw/mwlua/corebindings.cpp` `getGameDifficulty`, `mwmp/luabindings.cpp`.
- **Who:** nobody as shipped: `[rules].difficulty` is 0, where every sum is the same. Everybody on a server that sets another number.
  **Severity:** low. Ticket OT3-3772. Found by reading.

## What the player notices

With `difficulty = 50` an enemy's fire is three and a half times as strong and their sword is as weak as ever; one's own blade is not blunted either. The setting
looks broken, and mages have the hard game alone.

## Cause

Two halves reckon damage. The C++ half (`mwmechanics/difficultyscaling.cpp`: magic, elemental shields) takes the server's number and knows that a player on the
simulator is an avatar (OT3-88). The game's own script for blows asked this machine's slider, which nobody moves on the simulator, and took only a
`Player` object for a player. An avatar is the body of an NPC, so every fight was one between two NPCs, for which the setting does not count.

## Fix

`core.getGameDifficulty` gives the server's number while there is one, and the script asks the engine whether a body is an avatar (`mp.isAvatar`). Between two players the setting
does not count, as the script says. In single player nothing changes. At 0, as the server ships, the script leaves the blow before it
reckons anything: not a number of it is written again.

## Proof

Lua runner, "finding 2785": the game's own two combat scripts at difficulty 50 and 0, for a player, an avatar, two avatars, two NPCs and a wound nobody struck; and at 0 that a blow is
left to the last digit, a bare fist's too. Run green on 27 December, the engine files through the syntax gate. Not played.

- **Needs:** an engine rebake and a peer rebuild (C++ and Lua). Old and new do no harm to each other.
