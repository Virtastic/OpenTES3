# 641: a slave one player freed was gone for everybody

- **Where:** `server/tools/scan-quests.mjs` (`selfToggleGates`, `memberGates`, `refEffects` -> phase-refs.json);
  the shared write is `worldstate.ts` `enabled()`. Retail: `slaveScript` (153 slaves), `eleedalScript`.
- **What:** "go free" sets `slaveStatus 3`; on the liberator's next cell change the script Disables the slave. The script
  is client class, so the report comes from the liberator's client. Only 7 of the 153 slaves were phase refs, so
  for the other 146 the Disable was judged as a shared toggle:
  - the cell held by a sim peer: refused, right for the others, but the liberator met the slave again after a relog;
  - no holder: written to the shared row, relayed and saved. That is the ordinary case for an interior, because the script
    fires on the frame of the cell change: the report arrives with the PlayerCellChange, before the peer takes the
    cell. An interior is also released as soon as its last player leaves.
- **Result:** the slave is gone for every other player, for good. Slaves are finite: Twin Lamps members ask for more than
  15 or 20 freed (`HH_TwinLamps1`), Jobasha's line for more than 30, so later players would run out. The Caldera mine
  slaves (`IC13_slave`) and Dahleena (`HR_CalderaDisrupt`) are quest steps.
- **Reproduce:** `server/test/freedslave.test.ts`: the second case is the old table, Bob does not see the slave.
- **Who:** strangers and friends. **Severity:** high (permanent, shared).
- **Fix (OT3-1959):** a script that already runs on the character's client and hides its own object behind an own local
  that a dialogue result sets is marked `talk-gate`, and its objects are phase refs, like the `member-gate` of finding 116.
  Retail diff: 146 slaves added, 8 rows gain `disable`/`aifollow`, no script changes class, no other table changes.
  - A slave killed by a player is now a storied death too (the killer's own), not a shared corpse for 72 hours.
- **Not done:** a slave already hidden in the live world's saved cells stays hidden. The live log of 9 days has no
  line naming `slaveScript`, but such a write is not logged, so this is unknown. Staff can enable the ref.
- **Proof:** questscan.test.ts "finding 641" (fails before), freedslave.test.ts (server, both tables). Needs a peer
  rebuild (tables). Not played.
