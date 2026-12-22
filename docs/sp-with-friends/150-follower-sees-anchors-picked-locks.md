# 150: a party follower's cell state carried the anchor's picked locks and takes, not their own (OT3-1619)

- **Where:** `server/src/core/worldstate.ts`: `sendCellState`, the snapshot frames (`frameFor`), `pushViewShift`, and the lock checks of `door()`, `ContainerOpen` and the container ops.
- **What:** while B follows a party anchor A (partyphase.ts `worldOf`), B sees A's world, A's facts. But the cell body also took the per-character ROWS from A: `doc.unlocked` (hand unlocks, OT3-381), `doc.taken` (OT3-165), `doc.disarmed` (finding 021) and the container copies. Every server check (take, open, swing, container op) reads B's own rows. So B's game and the server disagreed:
  - a door or chest A picked was shown open to B; B's open of the chest got no contents (`world.container_locked_for_viewer`);
  - a lock B picked showed locked again at B's next entry or view shift;
  - a unique floor item B had taken came back for B (and the take was refused `gone`); one only A took was hidden from B.
  - A lock fact of A's world (A's quest locked a door or chest: Sadri's and Velas's doors, an expired rented room, OT3-272) beat B's own pick. B picked it, B's engine opened it, and every take was refused as `locked` and undone.
- **How to reproduce:** A and B in a party, B following. A picks a locked chest; B opens it: B sees it open and gets nothing. Or A's rental has expired (door locked by A's fact); B picks the door: B's next entry shows it locked again.
- **Who is affected:** party members following an anchor. Solo play is not.
- **Severity:** medium (locks and loot fail silently for a friend, the core of playing together).
- **Fix:** `rowsCharOf`: a human's per-character rows are their own (a stronghold guest keeps the host's, as ContainerOpen already did). It is used for the body, the shared-base check (`viewerFree`), the frames and the view-shift snapshot. `lockView`: a player's own hand unlock beats a lock fact of ANOTHER character's world they see (in their own world their pick clears their fact, and a later quest relock of theirs still wins, as before). The view-shift deltas read the recipient's own unlock too.
- **Proof:** `server/test/questinventory.test.ts` "a party follower's own picks and takes are theirs in the anchor's world" fails on the old code ("the anchor's pick is not the follower's") and passes now. Server only, no rebake.

## The hunt (pass 82): doors and load doors in the per-character world
- **Retail scan** of every `Lock`/`Unlock`/`Disable`/`Enable`/`SetPos`/`Activate` on a DOOR id in scripts and dialogue results, plus door-attached scripts: 49 explicit sites (17 rented-room doors, Sadri, Velas, Ignatius, the Thirsk doors, Rigmor) and 47 self-scripted doors (Raven Rock colony, the strongholds, the Udyrfrykte lair). All placed ones are phase refs in the scanner's tables (OT3-514's lock-owned rule covers the Pub_* doors), so B keeps their own state. Not phase refs: chargen doors (private opening), `ex_nord_door_lair` and `door_ravenrock_mine` (not placed), the Great Bazaar play's door swing and a commented-out Rigmor gate activation (cosmetic). No SetPos/Position on any door in retail.
- **(a) Picked separately, crossing together:** each pick is the picker's own; correct when neither follows the other. Following was the defect above.
- **(c) Both through one load door at once:** the teleport is each client's own; followers are carried by the peer per owner (findings 014, 020, 045). Nothing new found.

## Proof 16cdd7c5: s1564 step 3 judged a rule the server does not have (scenario)

Both tries failed "B never picked the chest but got its state": B's ContainerState held all 10 gold,
i.e. B's OWN view (A's take is A's), so the rows were B's as the fix intends. The server serves an
ordinary content chest's contents whatever its lock: `lockRefused` (phase/inventory.ts) refuses an
open or a take only on a lock fact or a phase-table lock (`contentLock` = the scanner's 21
phase_locks refs); the lock level of any other chest is not known server-side. The `chest:open` and
`chesttake` hooks reach `objects.onActivate` and the store whatever the engine's lock, so "no state"
and "the take moves nothing" could never hold. No server log line for B's open either way
(`world.container_locked_for_viewer` absent). Finding 150's symptom is B's engine showing A's pick:
step 3 now asks B's engine (new test hook `chest:locked` -> `chestLocked`), step 4 checks B's own pick
opens it there, step 5 that it stays open after re-entry. `server/test/s1564plan.test.ts` (fails on
the old step 3). Engine rebake (test hook).

Side note (not finding 150): since the server cannot tell an ordinary chest is locked, a modified
client could take from any locked non-quest chest; an honest engine never opens the window. Filed
separately.
