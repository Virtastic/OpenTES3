# 047: An NPC a script revealed on the street and hid indoors came back: the street's enable row re-enabled it wherever it stood

| | |
|---|---|
| Category | scripts, quests, persistence |
| Severity | low-medium: an NPC a quest has dismissed (Disable) reappears for a passer-by and on the peer |
| Who | anyone near a scripted NPC that was revealed in one cell, walked to another (an escort, a follower, a wanderer) and was hidden there |
| Status | fixed, unbaked (4bdb5682d). Peer (server TS) |
| Ticket | OT3-1063 (pass 17, queue item 1) |

## Where

- `server/src/core/worldstate.ts` `enabled`: a script's Enable/Disable of a ref is the shared row `enabled[ref]` of
  the cell named with it, where the actor stands.
- `openmw/files/data/scripts/mp/objects.lua` `WorldCellState.enabled` / `.disabled`: rows applied by ref, wherever the
  actor stands (only a quest-relocated ref, OT3-271, is skipped).

## How to reproduce (read from the code)

1. A script reveals an NPC on the street (A): row `true` in A.
2. It walks indoors (B) with its player, and a later script there Disables it: row `false` in B.
3. A's next state (a friend walking past, the peer at A's next grant) enables it again, wherever it is.

## Root cause

The same as 044 and 046: a row filed by cell, applied by ref, never moved with the actor.

## Fix

`ActorCellChange` (non-variant) moves the row (`rehomeEnabledRow`); the moving value wins over an older row at the
destination. Phase facts (a phase-relevant ref's enable) are filed under the ref's home cell and are not affected.

## Proof

`server/test/enabledhome.test.ts`: the peer enables an NPC in 0,0, it crosses into 1,0, the peer disables it there; a
viewer entering 0,0 gets no `enabled` row for it in 0,0 and the `disabled` row in 1,0. On the old code 0,0 still
enables it. causer, effectcheck, actor, stageenable, worldstartup and placement-enable-note pass; tsc clean.

## Also checked in pass 17 (the rest of queue item 1, no defect)

- **Disposition**: per ref (`sharedDisp`, the character's `dispositions[ref]`), not per cell.
- **AI packages and follow state**: `follows[ref]` already moves (`storeFollow`); `ap`/`cm` are relayed, not filed.
- **Crime witness memory** (`cm.alp`): relayed, not filed per cell.
- **Death records**: filed where the actor died, and a dead actor does not walk. The restart case is in 045's notes.
- **Summons and other runtime actors**: their `placed` row, inventory row and pickups move (`rehomeNet`, OT3-1163);
  045 also drops their snapshot entry.
- **`moved` rows**: no client or peer sends `ObjectMove` any more (script moves are ScriptEffect facts under the home
  cell), so no stale pose of an actor is filed.
- **Container views** (`views[charId]`) live inside the inventory row and move with it (044).
