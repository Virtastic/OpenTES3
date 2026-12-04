# 119: the Dome of Serlyn fabricant machine's interlock was split between the client and the sim peer

| | |
|---|---|
| Ticket | OT3-1583 (child of OT3-1063) |
| Where | server/tools/script-class-overrides.json (`sotha_machine2`); scripts sotha_machine1 / sotha_machine2 (Tribunal.esm, Sotha Sil, Dome of Serlyn) |
| Who | every player at the fabricant machine in the Dome of Serlyn (Tribunal main quest, TR_SothaSil) |
| Severity | medium (the puzzle does not behave as in the single-player game) |
| Status | fixed, unbaked (peer: phase tables) |

## What

Found by auditing every ref in member-reads.json (finding 117, 62 refs): for each `<object>.<local>`
a client-class script reads, who writes it, and on which engine. All writers are client class
or dialogue results, except one pair. The fabricant machine is one interlock over two lever scripts:

- `sotha_machine1` (lever 1, door 1, the fabricant timer) is client class (GetStandingPC). It lets
  lever 1 move, and makes a fabricant every ~25 s, only while `"act_sotha_mach_door2".state == 0`.
- `sotha_machine2` (lever 2, door 2) was world class (world-only, on-activate): it ran on the sim
  peer, and it moves only while `"act_sotha_mach_door1".state == 0`.

The peer's write of door2.state never reached any client's engine, so on the client door 2 always
read shut: lever 1 was never locked by an open door 2, and the machine kept making fabricants with
door 2 open. Lever 2 judged door 1 by the peer's copy, not the character's own.

## How to reproduce (before the fix)

In the Dome of Serlyn pull lever 2 (door 2 opens on the peer), then pull lever 1: it moves (single
player: "LockedDoor" sound and no move), and fabricants keep coming out with door 2 open.

## Fix

`sotha_machine2` is overridden to client class (textHash 39422648d28c0aa2), like the OT3-943 water
levers: both levers, both doors and the timer run on the character's own engine, against the
character's own door locals (filed with the cell). Retail scan diff: exactly sotha_machine2
world -> client; no other table changes.

## Proof

server/test/sothamachine.test.ts fails without the override (and on retail pins the text hash and
the cross reads). Needs a peer rebuild; no scenario.

## Rest of the audit (no defect)

Museum of Artifacts (Torasa Aram's 33 display locals: museum* scripts, client), the Mage monopoly
votes (dialogue on the councillors), Dren's slaves, the stronghold wives, the Colony Nords, the
spriggans, the Chamber of Song pipes, Krish's door, Taren Andoren's walk, Ignatius Flaccus' bots,
Calvus' contract, Melur Savil, the Skybreak power boxes, the Sotha Sil doors (sotha_alma,
sothaoillever): every writer is client class or a dialogue result, so the character's own values
are the ones the login replay brings back.
