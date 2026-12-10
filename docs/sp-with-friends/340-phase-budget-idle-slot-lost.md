# 340: the phase budget gave up a friend's idle peer slot for nothing

- **Where:** `server/src/phase/budget.ts` (`PhaseBudget.makeRoom`), sim peer phases.
- **What:** a waiter blocked by both the per-cell and the region cap first released the cell's
  idle slot (its holders online elsewhere, inside `releaseGraceMs`), then was refused by the
  region cap anyway. The released key was also admitted in another cell, so no engine bit was
  freed. The cell was re-sent to the peer and the friend's phase overlay in it vanished, and it
  happened again each time the friend walked off.
- **Reproduce:** perCell 1, perRegion 2; k1 in A, k2 in B and C; B's k2 goes idle while k3
  arrives in B (test below).
- **Who:** friends in busy regions near the caps (60 keys per region, 8 per cell). **Severity:** low.
- **Root cause:** `makeRoom` released the cell victim before checking the region cap.
- **Fix:** both caps are checked first; idle slots are released only when the admission then goes
  through (a cell victim held by that cell alone frees the region bit itself).
- **Proof:** `server/test/phasebudget.test.ts` "an idle slot is never given up for a waiter the
  region cap still refuses" (failed before, passes now). Server only: no engine rebake, no peer
  rebuild. Plane OT3-1751.

Also checked, no defect: across retail tables (Morrowind + Tribunal + Bloodmoon), each
explicit stage enable, disable or move resolves to a placed ref whose phase-refs row lists the
stage (719 of 753; the rest are `player` teleports, or display-only phaseKeys missing on a move's
destination cell). 61 of 62 stage enables and all 319 gated enables resolve to exactly one ref.
