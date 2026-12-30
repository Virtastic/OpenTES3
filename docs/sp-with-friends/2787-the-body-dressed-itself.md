# 2787: a player's body on the simulator dressed itself, and Disintegrate Armor ate the spare from the pack too

- **Where:** `openmw/apps/openmw/mwmechanics/spelleffects.cpp` (`disintegrateSlot`, `removeBoundItem`), `openmw/apps/openmw/mwworld/inventorystore.cpp` (`add`, `remove`).
- **Who:** everybody online whom Disintegrate Armor or Disintegrate Weapon strikes while a second piece is in the pack. **Severity:** medium, rare. Ticket OT3-3782. Live has it. Found by reading.

## What the player notices

A piece of armour breaks under the spell. In the original the place stays empty and the rest of the spell goes on to the next piece worn. Online the spare cuirass in the pack is used up as
well, though it was never put on. With a weapon the same: the first one breaks, and the best other one in the pack after it.

## Cause

The engine finds a replacement for everybody but "the player". On the simulator that is the idle body; the players are bodies beside it, so the rule took them for townspeople and dressed
them in the best of the pack. The spell went on every frame and found the new piece. The state of all pieces goes back to the page (every 2 s), so the player lost both.

The same rule ran when a bound item ended: until the page's next word about what it wears, about half a second, the body fought in the best of the pack and not in what the player had chosen.

## Fix

A player's body puts on nothing by itself (`isPlayerOrAvatar` in the four rules, and in the two of an effect that no spell in the game has). What is worn is said by the owner's page. An NPC does as before, and
so does the page's own player.

**Two of a kind** (the reader's find). The page hears of the broken piece up to two seconds later, and until then two places of the body's Lua put the twin of the same name on: the hand that is filled again every half second
(`avatar.lua` `rebindAmmo`), and any repeat of what is worn (`shared.equipWhenReady`), for armour as well. Now a slot stays empty when the very piece that was put on is broken, until the page says something new about
that slot, or for five seconds: who takes the twin in hand at once says the same word as before (1523).

**Stays:** a bound piece that comes and goes between two looks of the page (half a second) is not spoken of; a weapon is back in hand within half a second, armour at the next push. And what is given to a body in its very first moment, before it
knows that it is a player's, is put on as before; the push that follows puts it right.

## Proof

`server/test/theplayer2787.test.ts`: the two functions cut out of the engine and run on the host for the page's player, a body and an NPC; the two lines in `inventorystore.cpp` by reading. Two of a kind: Lua runner "finding 2787". Written, not
run. Not played.

- **Needs:** a peer rebuild with its Lua (the page's build is the same as before in what it does).
