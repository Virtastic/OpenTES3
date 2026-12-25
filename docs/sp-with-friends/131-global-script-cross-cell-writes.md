# 131: A dialogue-started global script's write to an object local in another cell was never filed

| | |
|---|---|
| Ticket | OT3-1595 (child of OT3-1063) |
| Where | server/tools/scan-quests.mjs (`memberWrites`: rows keyed `script:<id>`); core/quests.ts (`scriptMemberWrite`, `scripts` records `scriptsStoppedAt`); core/players.ts; quests.lua (`armCrossWatches`, `flushMemberVars`, `MP_MemberWrites`, `MP_MemberVarUpdate`) |
| Who | Tribunal Mournhold side quests (Therdon, Holmar/High Pockets, Drathas Reyas, Ilnori/Bols, Ignatius), Aryon's wizard spells, Frald's day counter, the soul gem quests (Skink, Llunela), Calvus' contract, the colony assassin, the Wild Hunt |
| Severity | medium: the NPC's state reverts at relog |
| Status | fixed, unbaked (peer: phase tables + server; engine: client Lua) |

## What

Finding 130's member-writes rows key the writer by its CELL (an attached script's object). A
client-class global started from dialogue has no cell: TherdonCellCheck runs from "drink away"
and on CellChanged, i.e. right after the player left the Winged Guar, sets `therdon.change`. The
server refused that write as out of reach and the client never watched it, so it lived only in the
engine: lost at relog. Retail has 15 such rows (13 scripts).

## How to reproduce (before the fix)

In the Winged Guar choose "drink away" with Therdon, walk out, relog: Therdon's `change` is 0 again.

## Fix

- Scanner: for every client-class global (no attached object) its `set <obj>.<local>` writes go
  into member-writes.json under `script:<id>` -> target cell -> ref -> locals.
- Server: such a row is accepted only while that script is in the character's running list
  (`doc.scripts`) or was reported stopped in the last 10 s (it stops itself on the same frame as
  the write, and its GlobalScriptsUpdate may come first). Filed on the writer only, as in 130.
- Client: while the global runs the target is resolved and watched under its own key (`x:<id>`,
  beside any own-cell watch of the same NPC); it sends nothing while the player stands in the
  target's cell (the own-cell watch covers it) and sends the listed locals once the player is out.

## Proof

memberwrites-script.test.ts (filed for Ann while TherdonCellCheck runs, refused for Bob who never
started it, accepted inside the stop grace; fails on the old code); questscan.test.ts "finding
131"; Lua runner "finding 131 quests.lua". Needs a peer rebuild and an engine rebake. No scenario run.

The client half was never wired in the game until finding 499 (OT3-1883).

**With script classes off** this was not cured until [1391](1391-forgotten-with-script-classes-off.md): the page did not file what `hircine1Script` had set.
