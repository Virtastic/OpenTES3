# 021: One character's probe or sprung trap takes the trap away for everyone, for good

| | |
|---|---|
| Category | lockpicking and traps; per-character world; persistence |
| Severity | medium: in the one world, the first character through a tomb, a stronghold or a guild hall disarms or springs every trap in it for every later character, permanently. There is no trap damage for them, no Probe use and no Security training from traps. With a friend it is inconsistent too: A's probe disarms the chest for B, while the lock A picked stays locked for B |
| Who | every character who reaches a trapped door or container after someone else; every party where one member probes and another picks |
| Status | fixed, unbaked: ebf057185 (branch ot3-fan-sp1063g), peer image (server) |
| Ticket | OT3-1063 (queue item 4 of this pass, the broad hunt: lockpicking and traps with two players) |

## Where

- `server/src/core/worldstate.ts` `trap` (OT3-366). The client's 1 s cell poll reports a trap that went away
  (`ObjectTrap`: a probe disarmed it, or an activation sprang it). The server kept it as the cell doc's shared
  `traps[refKey] = true`, relayed it to the cell, and replayed it to everyone in `WorldCellState.traps`.
- OT3-366's own comment gives the rule it followed: "shared and persisted like a hand unlock (OT3-272: a lockpick
  stays shared)".
- OT3-381 (decision OT3-420: "Hand unlocks are per character; shared lock state stays the content default") then
  changed hand unlocks to be the character's own (`doc.unlocked`). The trap was left shared.

## What

1. A and B reach a trapped, locked chest.
2. A probes the trap and picks the lock.
3. On B's screen the chest is still locked (A's unlock is A's own), but the trap is gone (relayed to B's engine).
   B's lockpick still means something; B's probe has nothing to do.
4. In the persistent world, the trap never comes back for anyone. Every later character finds the dungeon's traps
   gone, whether a stranger disarmed them or sprang them on themselves.

## Root cause

OT3-381 changed the rule that OT3-366 had copied, and did not carry the change over to traps.

## Fix

- A human's removal is kept **per character**: the cell doc's `disarmed`, refKey to charIds. It works the way
  `unlocked` does:
  - bounded per character per cell (as the hand unlocks are);
  - replayed only to that character on every entry (`cellStateBody`'s `traps` = the shared removals plus the
    viewer's own);
  - relayed to nobody;
  - forgotten with a deleted ref;
  - pruned with an erased character (`pruneCharacters`);
  - counted as the viewer's own state (`viewerFree`).
- `[economy] handUnlocksShared = true` keeps the old shared rule for traps, as it does for locks.
- Trap damage is unchanged. The springing client's engine casts it on its own player (finding 006 / OT3-1099).
- PROTOCOL.md describes both rules.

## Decision note

This applies the maintainer's existing decision (OT3-420: hand unlocks per character) to the one removal that
OT3-366 modelled on a hand unlock. If traps were meant to stay shared, the operator switch above restores that,
and the coordinator can flag it for the maintainer.

## Proof

- `server/test/traps.test.ts` 4/0. The new cases:
  - A's disarm is not relayed to B, is not replayed to B, is replayed to A, and is on disk under A;
  - under `handUnlocksShared`, the shared rule holds (relayed once, replayed to all);
  - `cellStateBody` merges the shared removals with the viewer's own; prune drops a gone character's.

  Both new cases fail on the old code.
- handunlock 3/0, trapselfharm 2/0; tsc clean.

## Checked, nothing found (the rest of this hunt item)

- Lockpicking with two players: a hand unlock is the picker's own (OT3-381, handunlock.test.ts). A friend's
  copy stays locked, and a locked container's contents are not served to them (`lockRefused`).
