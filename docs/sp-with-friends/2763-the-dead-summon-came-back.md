# 2763: a summoned creature that was killed lived on in its summoner's magic

- **Where:** `openmw/apps/openmw/mwmechanics/summoning.cpp` (`purgeSummonEffect`); the way to the page is finding 2040's (`mwmp/puppets.*`
  `noteAvatarMagic`, `avatars.lua` `avatarEffectsTick`, `identity.lua` `applyPeerEffect`).
- **Who:** whoever summons, alone and with friends. **Severity:** low. Ticket OT3-3719. The live release has it.

## What the player notices

The enemy kills your Scamp. In the original the spell is over with the creature: the icon goes. Here the icon stayed to the end of the spell, one or
two minutes. A login within that time, or a simulator that started again, called the creature once more, unhurt.

## Cause

The creature stands on the simulator, and so does the end of the spell. The page holds the same spell with nothing behind it. It heard only that the spell
is missing on the simulator, and that is no reason for it to take its own spell off (OT3-820: a fresh body has none of them yet). Finding 2040 gave the
simulator a word for "taken off", and used it for Dispel and the cures only.

## Fix

The engine on the simulator says it for a killed summon too, with the same word. The page takes the spell off, tells the server, and it is not saved any more.

## What is left

- A spell that calls two or three creatures, or does something else as well (Daedric Scourge, Aryon's right glove, Bitter Mercy, a made one), runs on while
  the rest of it does, and the icon of the dead creature with it; a login calls all of them again.
- A living summon that comes back with a login is unhurt again. The original keeps its wounds in the saved game.

## Proof

`server/test/slainsummon2763.test.ts` reads the engine's source; the rest of the way has finding 2040's tests. Run green on 27 December, the
engine file through the syntax gate. Not played.
Needs the peer built again.
