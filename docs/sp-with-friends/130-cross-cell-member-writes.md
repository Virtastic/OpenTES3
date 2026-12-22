# 130: A client script's write to an object local in another cell was never filed

| | |
|---|---|
| Ticket | OT3-1594 (child of OT3-1063) |
| Where | server/tools/scan-quests.mjs (`memberWritesOf`, `memberWrites` -> member-writes.json); core/content-table.ts (`setMemberWrites`, `memberWriteAllowed`, `memberWriteList`, `memberRestoreOf`); core/quests.ts (`crossMemberWrite`, `sendMemberWrites`); net/connection.ts (join); server.ts (`sendPhaseView` restore); quests.lua (`MP_MemberWrites`, `armCrossWatches`, `crossSent`); objects.lua `resolveInCell`; outbox.lua (a cross write is not expendable) |
| Who | every character on HH_ReplaceDocs, MG_ReturnBook, the Sarethi duel/Varvur, Neminda's Alvis Teri, Dilborn/Thrud, High Pockets, FG Hrelvesuu, J'Saddha's followers |
| Severity | medium: lost at relog, and an older own value replayed over it (MG_ReturnBook's chest ending could never come) |
| Status | fixed, unbaked (peer: phase tables + server; engine: client Lua) |

## What

The client watches object locals only in the player's cell (armOwnCellWatches), and the server
refused a MemberVarUpdate for a cell out of reach. An attached client-class script that sets
another object's local in another cell (sirilonweChest in Vivec's guild sets Edwinna's `bookInBox`
in Ald-ruhn's) changed only the engine's memory: gone after a relog, and at the target's cell entry
the cell-state replay of an older filed value (MG_StealBook's dialogue files `bookInBox 0`) undid it.

## How to reproduce (before the fix)

Take MG_StealBook, then return the book to Sirilonwe's chest instead (MG_ReturnBook). Walk to the
Ald-ruhn guild: Edwinna's `bookInBox` is 0 again and the chest ending never comes. Or relog anywhere.

## Fix

- Scanner: `member-writes.json`, writer cellKey -> target cellKey -> refKey -> [locals], for every
  attached client-class script's `set <obj>.<local>` on a ref placed in another cell. Retail
  (Morrowind+Tribunal+Bloodmoon), 12 rows: Eight Plates -> Redoran council entrance
  (murderedalvisteri), Nchurdamz -> 17,-6 (questover), -10,15 -> -11,15 x3 (follownow), Hlaalu
  records -> Caldera governor's hall (replaceddocs), Nerano manor -> Sarethi manor
  (duelondresnerano), Vivec guild of mages -> Ald-ruhn guild of mages (bookinbox), Venim manor
  right wing -> Sarethi manor (varvurmoved), Old Mournhold sewers -> Godsreach (dilborndead),
  Godsreach -> Winged Guar (elfdeath), Godsreach -> sewers (thruddead).
- Server: an out-of-reach write is accepted exactly when that row lists (player's cell, or the cell
  left inside the 5 s grace) -> (named cell, ref, local). It is filed on the writer's character
  only: not relayed to the cell, not forwarded to the peer, never another character's row. Every
  other out-of-reach write is refused as before. The rows go to each human client at join
  (`MemberWrites`). The login restore of finding 117 now covers member-reads plus member-writes.
- Client: while standing in a row's writer cell, the target is resolved (its store loaded) and
  watched; only the listed locals go out, under the target's cell, flagged `cross` (never dropped
  by a full outbox). Ordering: a local this session wrote across cells is newer than anything the
  server can replay (the cell state filed before the write, the login restore still queued), so
  such a replay is skipped (`crossSent`). The server files the newest value, so the next session's
  replays carry it.

## MG_ReturnBook (finding 129), by reasoning

sirilonweChest is client class since finding 129, so A's engine sees the book A put in and sets
Edwinna's `bookInBox` 1. A's cross watch (Vivec guild is the writer cell) sends it under the
Ald-ruhn guild; the server files it on A. Entering the Ald-ruhn guild, the cell state replays 1 (and
A's client would skip an older 0 anyway); Edwinna's dialogue reads 1 and the chest ending comes. B,
who never returned the book, keeps B's own value. After a relog the full PhaseView restores it.

## Proof

questscan.test.ts "finding 130" (fails on the old scanner: no member-writes.json);
memberwrites.test.ts (unit + wired: filed for Ann, refused from another cell and for an unlisted
local, never Bob's, wins over the older 0 at cell entry, restored at relog; fails on the old code);
Lua runner "finding 130 quests.lua". Needs a peer rebuild (tables, server) and an engine rebake
(client Lua). Scenario s1559 (pass 59) plays it end to end: A steals the book from Sirilonwe's chest
and puts it back, Edwinna's bookInBox reads 1 on A's engine and 0 on B's, the chest ending (INFO
9005325072360828695, MG_ReturnBook 100) comes for A only, and A keeps it over a relog. Plan test
s1559plan.test.ts. Unrun (needs the peer rebuild and engine rebake).

The client half was never wired in the game until finding 499 (OT3-1883).
