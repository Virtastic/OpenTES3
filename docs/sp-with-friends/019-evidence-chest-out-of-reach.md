# 019: Goods confiscated in Seyda Neen can never be taken back; a picked evidence chest stays open for every later arrest

| | |
|---|---|
| Category | crime and jail; containers; the chargen sanctuary; persistence |
| Severity | medium: every character arrested near Seyda Neen (where most first thefts and arrests happen) loses the confiscated goods for good after the session; elsewhere, one pick of an evidence chest opens it for every later arrest |
| Who | every player arrested or fined near Seyda Neen; every player who breaks into an evidence chest once and is arrested again |
| Status | fixed, unbaked: ece2369a6 (branch ot3-fan-sp1063g). Engine rebake (client Lua) and peer image (server) |
| Ticket | OT3-1063 (queue item 1 of this pass: jail and the evidence chest with two players) |

## The question, and what was really there

The queue asked three things about jail with two players. Two of them hold:

- **A friend cannot loot the confiscated goods.** An arrest files them under the thief's own view of the
  evidence chest (worldstate.ts `confiscated`, OT3-475/574). A friend who breaks in sees the shared row, which is
  empty.
- **The friend's clock and skills do not move.** The days served reach the server as the jump detector's
  `reason = 'rest'` (world.lua `tickClock`), and that moves only the prisoner's own clock offset (m7.ts
  `personalRest`). The skill changes are the prisoner's own engine's (playerskillhandlers.lua `jailTimeServed`).
- **The release spot is right.** The prisoner is released at the closest prison marker's own position (OT3-743,
  jailrelease.test.ts). The friend is not moved, and followers stay behind, as in vanilla.

What does not hold is the vanilla way back: you break into the evidence chest for your goods.

1. Seyda Neen's evidence chest (`stolen_goods`, c:414037:0) stands in the Census and Excise Office, which is a
   chargen cell. objects.lua drops every report from a chargen cell (the chargen sanctuary). OT3-779 let the
   `Confiscated` note through, so the goods are filed, but nothing else gets through:
   - the hand unlock (`ObjectLock`, hand);
   - the open (`ContainerOpen`);
   - the takes (`ContainerOpRequest`).
2. So the server never served the thief's view, and never heard a take:
   - **within the session,** the engine's own copy of the chest still held the goods. A take from it went
     unreported, and the server's view kept the goods as well;
   - **from the next session on,** the chest opened as its content default (empty). The goods were gone for good.
3. **Elsewhere,** vanilla locks the chest again at every confiscation (`MechanicsManager::confiscateStolenItems`:
   `lock(50)`). On the server a character who once picked the chest kept their hand unlock (OT3-381, `doc.unlocked`)
   for good. On every later visit the next arrest's goods were in reach without a pick.

## How to reproduce

1. Steal in Arrille's Tradehouse.
2. Take the sentence from a Seyda Neen guard (s654 does this).
3. Relog.
4. Pick the evidence chest in the Census and Excise Office. It is empty.

The client log says `OUTBOUND DROPPED: ContainerOpen why=chargen-cell` (and `ObjectLock`, `ContainerOpRequest`).

## Root cause

The chargen sanctuary is decided by the cell alone, and the one container in a chargen room that is not tutorial
play is the evidence chest. OT3-779 exempted only the note that fills it.

## Fix

- **Client** (objects.lua `chargenMayLeave`): the evidence chest is known by its record, `stolen_goods`, the one
  the engine files into. It may send these from a chargen cell:
  - its `ContainerOpen`;
  - its takes and puts (`ContainerOpRequest`);
  - a hand unlock.

  A script's lock change on it, and everything else in a chargen room, stays local.
- **Server** (`confiscated`): a filed confiscation drops the thief's own hand unlock of that chest, so it is locked
  for them again, as vanilla locks it. The shared row and other characters' unlocks are untouched.

## Proof

- `server/test/confiscate.test.ts` 8/0. The new case:
  - a picked chest is locked again for the thief after a confiscation, and an open is not served;
  - after a new pick the thief is served the goods;
  - a friend who picks it sees an empty chest.

  It fails on the old code.
- handunlock 3/0; tsc clean.
- Lua runner 3898/0. The new checks:
  - the evidence chest is known by its record;
  - its open, take and hand unlock may leave the Census office, but a script lock on it may not, and nothing
    about another chest there may;
  - a take from it is reported, and a take from the desk chest beside it is not;
  - the wiring in `sendAddressed`.
- **To prove in a run:** s654, extended. After the sentence, relog, walk into the Census and Excise Office, pick the
  chest (or `unlock` it with a hook) and open it. The stolen item must be served and must come back into the pack,
  with no `OUTBOUND DROPPED ... chargen-cell` line for the chest in the client log and the item in the server's copy
  of the pack.

## Checked, nothing found

- The server's jail sentence timer (m7.ts `jail`, `isJailed`, the `jailed` refusals of summon, PartyFollow and
  /stuck) is never started: no client sends `reason = 'jail'`. That does no harm. The jail is instant in real time
  in vanilla too, and the screen lasts seconds. A timer of the sentence's game hours at the world's time scale
  would hold a 3-day sentence for over two real hours.
- A party member who was following the prisoner is not offered to follow them to the prison marker. The follow
  offer comes only from the Travel window (player.lua `travelWatch`).
