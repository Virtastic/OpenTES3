# 498: After a relog, a script that counts a chest in another cell saw the content default

| | |
|---|---|
| Ticket | OT3-1882 (child of OT3-1063) |
| Where | tools/scan-quests.mjs (`containerReads`), core/content-table.ts (`containerReadList`), core/worldstate.ts (`sendFarContainers`), net/connection.ts, persist/cellstore.ts (`peekContainer`); objects.lua (`MP_FarContainers`), quests.lua (`restoreScriptVars`) |
| Who | EB_Bone (`boneScript`, Jeanne's chest) and TG_SS_Enamor (`staceyScript`, the chest at Ghostgate); no other retail script |
| Severity | medium |
| Status | fixed, unbaked (peer: tables + server; engine: client Lua) |

## What

Every character has their own copy of a chest on the server (OT3-82). Their engine is given it with
the state of the chest's own cell, when they walk in. A client-class script that counts the chest
from another cell therefore reads the content default after a relog.

- **EB_Bone.** `boneScript` is a global started from dialogue. Its local `summon` is 1 while the
  haunting lasts, and it is restored at join (OT3-278). At stage 80 with `summon` 1 and no bone in
  the chest, the script writes stage 100 and removes the ghost. After a relog the chest was empty in
  the engine, so the quest ended by itself, from anywhere, with the reward still to collect.
- **TG_SS_Enamor.** The player puts the dagger and the note in a chest at Ghostgate and goes to
  Stacey in Vivec. `staceyScript` counts both from there to set `enamorInChest`. A relog on the way
  made both counts 0, so Stacey never knew, until the player went back to Ghostgate and returned
  without another relog.

## Fix

- Scanner: `container-reads.json`, cell -> ref -> items, for every container that a client-class
  script counts from a cell other than its own. Retail has exactly those 2 refs. No other table
  changes.
- Server: at join, before `GlobalScriptsSync`, the character is sent their own copy of each such
  container (`FarContainers`). A container they have no copy of is not sent, and nobody gets another
  character's. The row is read without loading its cell.
- Client: the chest is found by loading its cell's store and is filled there. A running script's
  saved locals are held back until the items have landed, because "the haunting has begun" beside a
  chest not yet filled reads as "the bone was taken".

## Proof

- questscan.test.ts "finding 498" and containerreads.test.ts "finding 498 wired" (Ann gets her copy
  before the scripts, Bob, who has none, gets nothing).
- Lua runner "finding 498", two groups: the locals wait, and the handler fills a chest in a cell
  never entered.
- With the scanner output, the join call or the wait switched off, the matching test fails.

Not run in the game.
