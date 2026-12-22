# 643: an ambush never rose on the server

- **Where:** `server/tools/scan-quests.mjs` (`memberGates`, mark `ambush` -> phase-refs.json); the refusal is
  `worldstate.ts` `enabled()` (`world.enabled_peer_only`).
- **What:** Startup hides some attackers and a script on another object shows them when the player springs the trap:
  - `clientScript` on Audenian Valius's client list (`EB_Clients` 30 -> 50, Vivec, Telvanni Enchanter): Hunger;
  - `BILL_GTs_Cursed_Chest` in the Sandas ancestral tomb: two skeleton champions, and the two corpses they replace go.
  - Both scripts run on the opener's client (the chest since finding 179). The sim peer holds the interior, and the server
    drops a client's toggle there unless the ref is a phase ref. None of these five was one.
- **Result:** the peer never stood the attacker up. By reading, the opener's browser alone shows one that nothing simulates,
  and a relog takes it away. The list and the chest can be taken without a fight. No quest is blocked.
- **Reproduce:** `server/test/ambush.test.ts`, the second case (the old table).
- **Who:** everybody, alone too. **Severity:** medium.
- **Fix (OT3-1997):** a script that Enables an actor which then fights the player (it orders `StartCombat Player` itself, or the
  actor's own script does) is marked `ambush`, and what it toggles is a phase ref: the opener's own attacker, nobody else's.
  Retail diff: those five refs, and `enable`/`disable` on two of Ignatius Flaccus's centurions that were phase refs already.
- **Proof:** questscan.test.ts "finding 643" (fails before), ambush.test.ts (server, both tables). That the peer's copy then
  takes the `StartCombat` order is by reading finding 177's table. Peer image rebuild. Not played.
- **Left alone:** Tarhiel (`fallingScript`) has no fight. See docs/quest-audit/side-quests.md.
