# 2421: a Charm ran out in the middle of the talk it was cast for

- **Where:** `openmw/files/data/scripts/mp/combat.lua` (`localCharm`). **Ticket:** OT3-3344.
- **Who:** everybody who uses Charm before a hard question. **Severity:** medium. **Live:** yes, 8093645c has it.

## What

In the original the world stands still while two people talk, so a Charm lasts through the whole conversation, however long one reads. Here no menu stops
the world, and the Charm's time ran on. Two of the game's enchantments (Zenithar's Whisper is one) last 5 seconds: over before the topic is found. The
common spells last 15 or 30 seconds, about one long answer.

## Fix

A Charm whose time is over while its caster talks to that person stays until the talk ends, and ends then. On anybody else it runs out on time.

## Proof

Lua runner "2421" (two of four checks failed before; the others are controls). Not played; s2229 plays it on the final build. **Needs:** an engine rebake (client Lua).
