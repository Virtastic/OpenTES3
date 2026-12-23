# 1572: with script classes on, a risen spriggan had none of its resistances

- **Where:** `openmw/apps/openmw/mwscript/statsextensions.cpp` (`OpModMagicEffect`), `companion.lua` and `shared.lua` (`resistOrder`),
  `server/src/core/scriptorders.ts`. **Ticket:** OT3-2851.
- **Who:** whoever fights a spriggan with magic or an enchanted weapon, alone or not, once `[sharing] scriptClasses` is on. **Severity:** low.

## What

A spriggan rises twice. Its script gives it `ModResistPoison 100` and `ModResistParalysis 100` at the first rising, and at the second magicka, fire and
frost as well. The six spriggan scripts are the player's by class, so with the switch on only the page runs them. The page hands a spell on to the
simulator before it asks for any resistance, and the simulator's spriggan had never been given them: spells that should do nothing did full harm.
With the switch off the simulator runs the scripts itself.

## Fix

`ModResist<effect>` by a player's script on a shared actor is an order to the simulator, as `ModHealth` and `ModStrength` are (findings 065 and 124): given
once however many pages say it, and again after the actor's next death. These orders have their own allowance per minute, so that four spriggans rising
together cannot use up the one their `Resurrect` needs.

`SetScale 1.2` in the same scripts still changes the pages only. The simulator's copy keeps its size, which matters for its reach by a fifth at most.

## Proof

`scriptorders.test.ts` (finding 1572) and the Lua runner. Not played. **Needs:** the engine, the client Lua and the peer image, together.
