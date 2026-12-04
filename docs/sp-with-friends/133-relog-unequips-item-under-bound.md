# 133: A relog while a bound item was out took off the real item it had replaced

| | |
|---|---|
| Ticket | OT3-1597 (child of OT3-1063) |
| Where | server core/playerstate.ts `applyEquipment` (the stored equipment); engine counterpart `MWWorld::Player::mPreviousItems` (player.cpp, saved in ESM::Player) |
| Who | anyone who casts Bound Dagger/Longsword/Mace/Spear/Axe/Battle Axe/Bow, Bound Shield, Boots, Cuirass, Helm or Gauntlets over a worn item and logs out (or reloads) before it ends |
| Severity | low: the real weapon or armour is still in the pack, but unequipped with no hint, so its armour rating or weapon is missing until the player notices |
| Status | fixed, unbaked (server only; OT3-1597) |

## What

A conjured item replaces the item worn in its slot. The engine remembers that item in
`Player::mPreviousItems` and puts it back on when the effect ends, and a save game carries the
list. The browser restores from the server's record, which had no copy: since OT3-629 a slot a
conjured item fills is left out of the stored equipment. After a relog during the effect, the
slot came back empty: the iron dagger or the boots stayed in the pack, unequipped for good.

## Reproduce (old code)

Wear an iron dagger, cast Bound Dagger, log out, log in: the dagger is in the pack, the hand is
empty (or holds the restored bound blade, and is empty when it ends).

## Fix

`applyEquipment`: a slot a conjured item fills keeps the item the record already had there,
while the pack still holds it (the same held check every slot gets). The restore wears it; a
bound effect restored with the actives conjures over it again, and the engine's own
`mPreviousItems` gives it back when the effect ends, as in vanilla.

## Proof

`server/test/boundequip.test.ts` "a bound item over a worn one keeps the worn one stored": fails
on the old code (stored `{}`), passes with the fix. Harness: not run (no rebake needed; server).
