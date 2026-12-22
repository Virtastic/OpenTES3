# 1376: Gaenor never vanished when he was struck

- **Where:** `openmw/files/data/scripts/mp/objects.lua` (`effectArgs`); the rule it met: `server/src/core/scriptorders.ts`
  (`target`).
- **Who:** everybody online with script classes on, also a player alone. **Severity:** medium (Tribunal, MS_Natural).
  **Ticket:** OT3-2542.

## What the player saw

Gaenor, the Wood Elf in the Temple Courtyard who wants a million gold, says a line when you strike him after the insult
(journal 15), and should then vanish before your eyes (journal 20) to come back days later with all his luck. He stayed
and fought, at his poor man's level, and could be killed there. Journal 20 was never written.

## How to reproduce

Talk to Gaenor, refuse him (MS_Natural 10), strike him, close his greeting.

## Cause

His script runs on the player's client and orders `Cast, gaenor_spell, "Gaenor"`: on himself, by his own name. The order
went to the server with "gaenor" as its target, and the server lets a script's cast go at the player or at the caster
only. A caster that is named was taken for somebody else, so the order was dropped (`world.script_order_dropped`, why
`target`). The script then waits for `GetChameleon == 1`, which never came. It is the only line of the kind in the three
retail files.

## Fix

An actor that names itself casts on itself, which is the engine's own rule for this command. The order goes out without a
target, and that is the form the server and the sim peer already carry out (ExplodeSpell).

The rest of the way was read: his Chameleon lasts one second. The sim peer tells it within half a second, with the time
already gone, so at least half a second is left on the player's copy for the script to see. In the private fight that the
blow starts this needs finding 1374, before which such a copy told nothing.

**Kept:** with script classes off no order of a client script is taken, and he still stays (finding 184).

## Proof

- Lua runner "finding 1376": the first check failed before and passes after; a cast at another actor still names it.
- Read, not played: the one second above, and the vanishing itself. Needs an engine rebake.
