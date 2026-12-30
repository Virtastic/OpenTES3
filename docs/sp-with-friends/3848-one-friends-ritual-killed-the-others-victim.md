# 3848: One friend's ritual killed the victim in the other friend's story

| | |
|---|---|
| Ticket | OT3-1063, OT3-1043 |
| Where | `mwmechanics/spellcasting.cpp` `CastSpell::explodeSpell`, on the simulator |
| Who | two friends on the werewolf road (BM_WolfGiver 80 to 110) at the Altar of Thrond together |
| Severity | medium: the other friend's victim lies dead before they have spoken with the witch, credited to them |
| Status | fixed, unbaked (peer) |

## What

s1465, first play, 28 December 2026. A played the rite to its end. B, 600 units off and still at 80, found the innocent dead. The
server had filed the death on B, 85 ms after A's rite laid down its ring.

## Root cause

`RitualTransform` places `ritual_ring`, whose script sets off a spell for the eye: 30 feet wide, one point of fire damage. The
innocent has one point of health. A's own lies dead by then. The simulator has one body for everybody, stood up again for B, and
the ring carries no mark of whose it is, so it met B's.

Five things in the game set off a spell by script: four such rings (`ritual_ring`, `hroldar_ring`, `ulfgar_ring`,
`glenmoril_ring_bm`), each of one point, and the bolt of a trap, which is meant to hurt.

## Fix

On the simulator the spell of a ring lying there reaches nobody. The pages still show the light, and their own hits with it were
refused already. Single player is as it was.

## Proof

- Lua runner: a source check, red before.
- s1465 on the next build.
