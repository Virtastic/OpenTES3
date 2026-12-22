# 117: Therdon2 shown to every friend by one character's chat; cross-cell object locals lost after a relog

| | |
|---|---|
| Ticket | OT3-1580 (child of OT3-1063) |
| Where | server/tools/scan-quests.mjs (`memberGatedSelfToggle` cross-object gates, `memberReads` -> member-reads.json); server/src/phase/viewmirror.ts `memberReplay`; server.ts `sendPhaseView`; core/content-table.ts `setMemberReads`; objects.lua `applyViewMembers`; engine mwlua/mwscriptbindings.cpp `getLocalScript` |
| Who | every friend of a character who talked to Therdon (MS_JobHunt 20, Mournhold) |
| Severity | medium (low-medium in play: a duplicate Therdon in the smithy for friends; the talker's own Therdon2 hidden after a relog) |
| Status | fixed, unbaked (peer: phase tables; engine: C++ + client Lua) |

## What

Pass 45's lead (a). Therdon2Script (Craftsmen's Hall) Enables Therdon2 once `therdon.change == 1`
(and Therdon alive), else Disables him. `therdon.change` is the character's own object local
(OT3-113), written only by the dialogue-started TherdonCellCheck. World class, the peer ran it on
the first talker's forwarded value: Therdon2 stood in the smithy for everyone, while friends who
never talked still had Therdon in the tavern (finding 116 made that per character).

Making it client class needed one more piece: a character's own locals reach their engine only
with the cell they are filed under (cell-state replay). Therdon's `change` lives under the tavern,
so after a relog a client entering the smithy first read 0 and hid Therdon2 for the character who
had sent him there.

## How to reproduce (before the fix)

A talks to Therdon (MS_JobHunt 20) and changes cell. B visits the Craftsmen's Hall: Therdon2 is
there for B too (and Therdon still in B's tavern). With only a class change: A relogs, goes straight
to the smithy, Therdon2 is gone.

## Fix

- Scanner: a condition on another object's local (`therdon.change == 1`) is a member gate
  (`<object>.<local>`); `memberGates` checks its writers on that object (plus bare Sets in that
  object's own scripts). Retail diff: exactly therdon2script world -> client; Therdon2's ref
  phase-relevant (disable, enable).
- New table `member-reads.json` (`memberReads`): every placed ref whose local a CLIENT-class
  script reads across objects (62 refs in retail; Therdon, Ilnori, the museum display, ...).
- Server: the full PhaseView at join carries `members` (cellKey -> refKey -> local -> value): only
  the character's OWN filed values of those locals, never a cell their screen shows (its cell state
  covers it), bounded at 512.
- Client: objects.lua loads the cell's store, resolves the ref and sets each local through the
  cell-state replay path. Engine: `world.mwscript.getLocalScript` now configures the locals of a ref
  whose cell has never been active (as the interpreter's member read does), so it can be set.

## Proof

questscan.test.ts "finding 117 ... Therdon2" fails on the old scanner. viewmirror.test.ts
"finding 117" (pure + wired: Ann's relog gets `members`, Bob never). Lua runner "finding 117
objects.lua". Needs an engine rebake and peer rebuild; no scenario run (C++ not compiled here).

Scenario: **s1555** (OT3-1582, `wasm-build/mp-scenarios/s1555-jobhunt-apprentices-per-character.mjs`, plan test `server/test/s1555plan.test.ts`): A plays MS_JobHunt by real dialogue, B beside A never talks; the hall and the tavern are checked for both, then A relogs in the hall. Not run yet (needs the rebake and peer rebuild).

## Proof run f694ab05: the relog step failed (both tries), and the second fix

s1555 passed every per-character step and failed only at "A sees Therdon2 after the relog". The
server log (`harness-out/s1555-...-a1-server.log`) shows the restore was sent
(`phase.view_mirror ... memberCells 2`) and, 49 ms later, `phase.capture disable c:25689:2
Therdon2Script from human` for A. The relogged browser had booted straight into the hall and run
Therdon2Script before its state was back (change 0, doonceB 0: Disable); notes are drained on the
first joined frame and the restore gate shuts MWScript only a frame after the Welcome, so that
Disable became A's own `disabled` fact. The hall's cell state then hid Therdon2, and the restored
doonce 1 kept the script from enabling him again.

- avatars.lua `dropPreRestoreToggles`: from a Welcome with a record until RestoreDone (or the
  gate's 20 s timeout), a script's Enable/Disable note is not reported; the cell state that follows
  sets the ref as the character's world has it. New characters and the sim peer are never held.
- objects.lua: the `members` restore goes to the front of the view queue (first view frame), not
  behind ~150 far cells.
- Lua runner "OT3-1580 -- login": both fail on the old code. Client Lua only: engine rebake.

## Proof run 4af9ae17: the relog step failed again (both tries), and the third fix

The hold worked: A's relogged client printed `script toggles before the restore: 51 not reported`
at the first joined frame, and the server filed no Therdon2 capture after the relog (the only
`c:25689:2` captures in `s1555-...-a1-server.log` are A's disable at 13:29:08 and enable at
13:29:48; f694ab05 had a third, the bad disable). The client printed no `therdon2 DISABLED via
cell state` either (f694ab05 printed it three times), and no echo note for Therdon2: the cell state
named him neither disabled nor enabled.

The cause: the hold stopped the report, not the Disable. The relogged engine ran Therdon2Script
before the Welcome (change 0, doonceB 0) and Disabled Therdon2 on itself. A's disable (first visit,
before the talk) and enable (after it) cancel out in capture.ts (`cur.t === 'disabled'` and an
enable = back to the world's state), so A has no fact on Therdon2: his view is the content default,
standing, and the cell state lists nothing for him. Nothing turned him back on, and the restored
doonce 1 keeps the script from enabling him.

- avatars.lua `dropPreRestoreToggles` now also undoes each dropped toggle on the engine
  (`objects.undoPreRestoreToggle`): the ref goes back to its value before its first pre-restore
  toggle (a fresh engine's content default), muted like a network apply. A ref a network apply has
  already set this session (the cell state) is left to it.
- Lua runner "OT3-1580 -- login: a pre-restore toggle not reported is undone on the engine": the
  Therdon2 check fails on the old code. Client Lua only: engine rebake.
