# 417: a supply chest or plant refills itself while it is looted, and the loot is never recorded

- **Status:** fixed on `OpenTES3`, needs a server (peer image) rebuild; the client guard needs an engine rebake
- **Ticket:** OT3-1861
- **Severity:** high (unlimited potions, scrolls and gems from one chest; loot missing from the record; items that cannot be taken)
- **Who:** anyone who opens the Mages Guild supply chest (`com_chest_02_mg_supply`), one of the Mournhold plants
  (`flora_plant_01` to `08`, `flora_sedge_01`, `02`), Ahnassi's drink barrel, or trades with a merchant whose
  levelled restock was rolled again. In the retail files: 12 container records (356 placed) and 13 merchants, 49 item ids.

## What the player sees

One of these, depending on whether the player's own engine already held the item in that container:

- the chest never empties: what is taken is back at once, and none of it reaches the character's record; or
- the soul gems and the book are missing from the chest; or
- a take that is reported is refused as gone, and the item leaves the pack again.

## Live evidence

- 2026-12-20 13:43 UTC, Balmora Mages Guild: right after the roll the client logged `-1 x bk_OriginOfTheMagesGuild` and
  `-3 x Misc_SoulGem_Lesser` "changed with no matching change in our pack": the two mixed-case entries, deleted.
- 2026-12-21 17:53 and 18:50 UTC, two other sessions at the same chest: the roll held a book the client did not have.
  No take was reported at all, and the server counted 5 and 10 potions as `item.unexplained_increase` seconds later.
  One of the two then sold the potions.
- That same session's story notes (a dialogue result, a Dark Brotherhood attack) then reached the server minutes late: each
  pass of the loop also queued a script note ([419](419-granted-items-fill-the-note-queue.md)).

## Cause

The server rolls these containers itself (findings 137 and 138) from `organic-loot.json`, which keeps the content file's
spelling. The engine names every item in lower case.

- `reconcile.reconcileInventory` counted an entry with `countOf`, which takes any letter case, and then shed every object
  whose id was not in the list, which is an exact match. A held item was found and then deleted. A missing one was created,
  shed on the next pass and created again, so the pass never ended. Each pass put the whole list back into the chest and
  reset the take watch.
- `ContainerOpRequest` matches the row with `===`, so a take of `misc_soulgem_lesser` from a `Misc_SoulGem_Lesser` row
  was refused.

## Fix

- `server/src/core/organic-loot.ts`: the table is read in lower case, so every roll is in the engine's spelling.
- `server/src/persist/cellstore.ts` `lowerRowIds`: rows already saved under the old spelling are corrected when their cell
  loads (`world.cell_row_ids_lowered`). Without it they would last 30 game days.
- `reconcile.lua`: the wanted list is in the engine's spelling, so no list can make a pass loop this way again. The server
  fix alone is enough for the live symptom.

## Proof

- `server/test/organic-roll.test.ts`: two tests. Before the fix the take was refused (`gone`) and the saved row kept its spelling.
- Lua runner, block "finding 417": before the fix 20 passes without settling and no book in the chest; now 2 passes and all
  of it there. `frameworld.lua` now treats ids as the engine does.
- `s1709-supply-chest-empties-once.mjs` opens the chest in the game, takes everything twice and reads the record. Not run yet.
