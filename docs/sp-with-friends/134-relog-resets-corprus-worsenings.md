# 134: A relog reset the Corprus disease's worsenings

| | |
|---|---|
| Ticket | OT3-1598 (child of OT3-1063) |
| Where | engine `MWMechanics::ActiveSpells` (ActiveSpellParams `mWorsenings`/`mNextWorsening`, kept by a save game in ESM::ActiveSpells); client `identity.lua`; server `PlayerCorprus`, doc `corprus` |
| Who | a character with Corprus (from Dagoth Gares, A2_2) who logs out or reloads before Divayth Fyr's cure (A2_3) |
| Severity | low: the Fortify Strength/Endurance share of every worsening is lost, and the next worsening comes a full day after the login |
| Status | fixed, unbaked (engine C++ + client Lua, server; OT3-1598) |

## What

Every 24 game hours the Corprus disease worsens: it lays its Damage Attribute and Fortify
Strength/Endurance effects (all AppliedOnce) once more. A save game keeps the count and the next
time on the disease's params. The browser restores from the server record, which had no copy: the
spellbook gives the disease back fresh at 0 worsenings. The damage survived (it is declared as
attribute damage), the fortify bonus did not, and the clock restarted at login. The cure also
gave back only one share of damage instead of one per worsening.

## Reproduce (old code)

Catch Corprus, wait 3 days (3 worsenings: +3 Strength/Endurance modifier), log out and in: the
modifier is +1 and the next worsening is 24 h after the login.

## Fix

Engine `ActiveSpells::getCorprusState`/`setCorprusState` (the latter lays the Fortify share of
the restored worsenings past the current count) and `mp.corprusState`/`mp.setCorprusState`.
`identity.lua` reports `PlayerCorprus` on change from the 1 s progression tick, and at join holds
the record's copy until the engine has applied the disease again, then puts it back once
(nothing is reported meanwhile, so the fresh 0 never overwrites the record). A cure reports `{}`,
which clears the doc's `corprus`.

## Proof

`server/test/corprusworsen.test.ts` (fails on the old code); Lua runner 4265/0 with eight
finding-134 checks. Needs the engine rebake before a harness verdict.
