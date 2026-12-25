# 2420: Charm cast again before it ran out piled up

- **Where:** `openmw/files/data/scripts/mp/combat.lua` (`localCharm`). **Ticket:** OT3-3343.
- **Who:** everybody who casts Charm twice on the same person. **Severity:** medium. **Live:** yes, 8093645c has it.

## What

A Charm counts in the caster's own talk with that person. Our page adds it there and takes it away when its time is over. Each cast was added to the one
before, so three casts of a 20-point spell within half a minute counted 60. In the original the same spell cast again takes the place of the one that
runs (`ActiveSpells::addToSpells`). Prices, bribes and every answer that asks for a liking were a few cheap casts away.

Different spells still add up, as in the original.

## Fix

The running Charm is remembered by person, spell and effect. A new cast ends it first.

## Proof

Lua runner "2420" (three of four checks failed before; the fourth is a control). Not played; s2229 plays it on the final build. **Needs:** an engine rebake (client Lua).

## Not changed

The simulator holds a Charm too, and there it counts for everybody who talks to that person while it lasts. By reading; the liking a page shows is its own.
