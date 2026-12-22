# 932: creatures a cell's scripts place, and its casters summon, were read with the game stopped

- **Where:** `Scene::collectCellFiles` names who stands in a cell, not who may yet appear.
- **What:** 20 retail scripts place an actor by name, in 40 cells (13 MB each in the median). 101 actors know a
  summoning spell, in 94 cells (8 MB). Each was read when it appeared.
- **Who:** whoever wakes a shrine's Dremora or fights a summoner. **Severity:** low.
- **Fix (OT3-2372):** once a cell is loaded, its scripts are read for PlaceAtPC, PlaceAtMe, PlaceItem and PlaceItemCell
  (`mwmp/scriptplaces.hpp`) and its actors for summoning spells; those creatures are fetched in idle time (finding 928's list).
  Nobody is held back when they appear: messages about them (a blow, a death) would be lost.
- **Not covered:** scripts that are on nothing in the cell (started by the journal or by dialogue).
- **Proof:** `idleaheadrules.test.ts` runs the reader over every retail script. No scenario of its own. **Engine rebake and page, together.**
