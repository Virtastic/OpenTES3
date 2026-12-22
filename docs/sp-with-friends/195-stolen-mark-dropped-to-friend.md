# 195: a stolen item dropped for a friend arrives clean; the thief keeps the mark

- **Where:** the drop and pick-up path (`objects.lua` drops, `worldstate.ts` ObjectSpawn / ObjectTakeRequest) against
  the stolen registry (`doc.stolen`, OT3-505, `server/src/core/stolen.ts`).
- **What:** a trade and the mail move the stolen marks with the items (`moveStolen`). A drop does not. The dropped net
  object has no owner, so the friend's engine records nothing when it is picked up, and the dropper's registry keeps
  its marks.
- **Reproduce:** steal a silver spoon from Arrille, drop it, and have a friend pick it up. The friend holds a clean
  spoon: an arrest does not take it, and the robbed owner's side sees nothing stolen. The thief keeps a mark for
  a spoon they no longer hold. The registry works per id, so an honest spoon they buy later can be taken on arrest.
- **Who:** friends who pass stolen goods by hand on the floor. This is the same laundering path that 194 closed
  for trades.
- **Severity:** low. Single player has no second player to pick the item up. Dropping a stolen item and picking it up
  yourself stays vanilla.
- **Root cause:** the marks live only in each character's registry, and only trade and mail move them.
- **Fix (OT3-1689, server only, no rebake):** a human's drop from the pack records the dropper's marks for the
  dropped count on the placed object (`PlacedObject.stolen`, `worldstate.dropMarks`; never on the wire). The dropper
  keeps them meanwhile, as their engine does. When another character's take is accepted (`worldstate.takeMarks`),
  up to that many marks leave the dropper's record (read-modify-write, so an offline dropper's doc is loaded) and the
  carried marks join the taker's; each connected engine gets its whole new list through `TradeApply` (id 0,
  `stolen`), the path a trade and the mail use, so the next `PlayerStolen` snapshot does not undo it. A pick-up of
  your own drop changes nothing.
- **Proof:** `server/test/stolendrop.test.ts` (thief drops 1 of 2, friend takes: 1 and 1; friend drops, thief takes:
  2 and 0; own drop re-taken: nothing sent). Harness scenario `s1603-stolen-drop-to-friend.mjs` written, unrun.
