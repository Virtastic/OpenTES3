# 1902: everybody who had a weapon out drew it again, with the sound, when you arrived

- **Where:** `scripts/mp/puppet.lua` (the stance), `mwmechanics/character.cpp` (`updateWeaponState`).
- **Who:** whoever arrives beside a fight, or beside people with a weapon out. **Severity:** low.
- **Ticket:** OT3-3006. Of a kind with the dead who fell again (OT3-2679), the doors that swung (OT3-2695) and the spells that burst (OT3-2714).

## What the player notices

You come upon a fight and everybody in it pulls out their weapon at once, with the sound of it, in the middle of their blows.

## Cause

A body is made with its hands empty. The first pose says that the weapon is out. The engine then plays the drawing, as for somebody who draws now.
A body the engine loads with the weapon already out (a saved game) stands ready and plays nothing.

## Fix

At a body's first pose `puppet.lua` says that it stands ready (`mp.standReady`), right before it sets the stance. The engine then puts the weapon in the
hand as it does for a loaded body: no drawing, no sound. This happens once for each copy. Who draws later, draws as ever, and is heard. The same holds
for bare fists and a readied spell. Creatures without an inventory are as before. A body that comes back into view after you were away counts as new.

The note cannot stay and swallow a later drawing: it is used up at the first weapon in the hand, and dropped as soon as the engine sees the
body with nothing out (a stance it refused, a weapon put away again) or the body is a copy no more.

A body that draws its weapon in the very moment you arrive has it in the hand at once: the two cannot be told apart.

## Proof

Lua runner, "finding 1902" (failed before the mend); `server/test/standsready1902.test.ts` reads the engine's half; the syntax gate passes. Found by reading;
not seen in a game. Needs an engine rebake. The live build of 9 December has the fault.
