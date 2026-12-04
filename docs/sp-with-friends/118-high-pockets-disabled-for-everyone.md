# 118: High Pockets left for every friend when one character finished MS_HolyElf

| | |
|---|---|
| Ticket | OT3-1581 (child of OT3-1063) |
| Where | server/tools/scan-quests.mjs `memberGatedSelfToggle` (grammar) |
| Who | every friend of a character who reached MS_HolyElf 100 or 200 (Godsreach, Mournhold) |
| Severity | medium (friends can no longer start or finish MS_HolyElf) |
| Status | fixed, unbaked (peer: phase tables) |

## Decision (pass 45 lead b)

highPocketsScript was left world in pass 45 because it is not a pure toggle. Reading it:
- `disable == 1` -> Disable. Only the dialogue-started HolmarCellCheck writes `high_pockets.disable`
  (stage 100/200, next CellChanged): the character's own local. On the peer, one character's ending
  sent High Pockets away for everyone. **A player is hurt**: fix.
- `change == 1` -> RemoveItem of his own clothes and ring (HighPocketsCellCheck, stage 30). On a
  client this is an item op on a phase ref, recorded as that character's fact (phase/inventory.ts):
  per character, as written.
- `OnDeath` -> `set holmar.elfdeath to 1`. Client-class OnDeath is granted to the killers
  (OT3-292, finding 066), so the killer's own holmarScript (already client) picks 120 vs 140.

So client class is right for all three. The member-gate grammar now also accepts RemoveItem/AddItem
on the script's own object, a number written to another object's local, and `OnDeath == 1`.
Retail diff: exactly highpocketsscript world -> client; his ref's ops gain disable, removeitem.

## Proof

questscan.test.ts "finding 117: highPocketsScript ..." fails on the old scanner. Peer rebuild; no
scenario run.
