# 499: The watch for a script's write to an NPC in another cell never ran in the game

| | |
|---|---|
| Ticket | OT3-1883 (child of OT3-1063) |
| Where | openmw/files/data/scripts/mp/global.lua (`actors.init` / `quests.init`), quests.lua (`armCrossWatches`) |
| Who | every character on a quest with a row in `member-writes.json`: MG_ReturnBook's chest ending, HH_ReplaceDocs, the Alvis Teri murder, the Nerano duel, Varvur Sarethi, Aryon's spells, Frald's day counter, Therdon, Holmar, Drathas Reyas, Ilnori, the soul gem quests, the Wild Hunt |
| Severity | high: findings 130 and 131 were reported fixed and were not, on the client |
| Status | fixed, unbaked (engine: client Lua) |

## What

Findings 130 and 131 file a client script's write to an object local in another cell. The client half
is `armCrossWatches` in quests.lua. It resolves the far object with `deps.resolveInCellFn` and
returns at once when that function is missing.

global.lua handed `resolveInCellFn` to `actors.init`, where nothing reads it, and not to
`quests.init`. So in the game the watch never armed, and no cross-cell write was ever sent. The
Lua runner tests of both findings pass the function to `quests.init` themselves, so they were
green. The scenario that would have shown it (s1559) has not been run.

## How to reproduce (before the fix)

Put the stolen book back in Sirilonwe's chest (MG_ReturnBook), relog, and ask Edwinna: her
`bookInBox` is 0 again.

## Fix

The line moved from `actors.init` to `quests.init`.

## Proof

Lua runner "finding 499": for objects, actors, combat, quests and admin, every `deps.<name>` the
module reads must be in global.lua's init of that module. Before the fix it named exactly
`resolveInCellFn` for quests (56 reads); the other four were complete. 4582 passed, 0 failed.

Not run in the game. s1559 (finding 130) plays it end to end and is the proof to ask for.
