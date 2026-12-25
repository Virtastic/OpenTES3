# 1467: a fast first blow or spell from the door hurt, or killed, on your screen alone

- **Where:** `mwmp/pagefight.hpp` (`hurtElsewhere`), `mwmp/puppets.cpp` (`isHurtElsewhere`), `mwmechanics/spelleffects.cpp`, `openmw/files/data-mw/scripts/omw/combat/local.lua`.
- **Who:** whoever strikes, shoots or casts within about a round trip of coming into a cell. **Severity:** high for whoever it hits (a quest may stop), rare.
- **Ticket:** OT3-2770. The gap finding 1466 left open.

## What the player sees

You come through a door and shoot at once. The bandit falls. For everybody else, and for the simulator, they stand there unhurt, and no quest hears
of the death. With a scroll or a spell nothing at all reaches the world: the page took the damage off its own copy and never sent the spell on.

## Cause

The page does no harm to a body that is marked as the simulator's. The mark comes with the simulator's first word on the cell, with the first pose, or with a
sweep once a second. Until then the page hurt the body itself, by weapon, by arrow and by magic.

## Fix

The page does not wait for the mark. It knows before the first cell loads whether somebody simulates this world (`peerRulesBody`), and then it
hurts nobody but its own player. A page still runs its actors itself while a character is made, in the two rooms of the opening, and
when no simulator is there. A weapon's blow is struck on the simulator anyway,
by your character's body there (`combat.lua` `onPuppetHit`); only the feel of that first one on the page (the sound of a miss, `OnPCHitMe`) is missing. A spell of ours is kept and goes out as soon as
`puppet.lua` is on the body. What an NPC wears or is (a ring, an ability) works on it as before.

## Proof

`server/test/hurtelsewhere1467.test.ts`: the rule, compiled with the host C++, and who asks it. Lua runner, "finding 1466": the game's own two combat scripts.
The syntax gate passes. Found by reading: not seen in any log, and not played in a browser. Needs the engine.
