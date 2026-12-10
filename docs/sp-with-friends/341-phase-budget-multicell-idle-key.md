# 341: a key idle in every cell that holds it was never given up for a region waiter

- **Where:** `server/src/phase/budget.ts` (`PhaseBudget.makeRoom`, `hasRoom`), sim peer phases.
- **What:** when the region's 60 engine bits were full, only a key admitted in exactly one cell
  could be given up early (inside `releaseGraceMs`) for a waiter. A player near a cell border has
  their key admitted in two or three cells (`cellsVisible`), so after they walked away that key
  sat idle in all its cells and was still not a candidate. The newcomer waited the whole grace
  (30 s), simulated as base on the peer: invisible obstacles, hits from NPCs they cannot see.
- **Reproduce:** perRegion 2; k1 in A, k2 in B and C; k2's holder walks off (online), k3 arrives
  in A (test below).
- **Who:** friends in a full region. **Severity:** low (bounded by the 30 s grace).
- **Root cause:** the region victim required `regionKeys[key] === 1`.
- **Fix:** `regionVictim` picks the key that is idle in EVERY cell holding it (oldest by its
  latest idle time) and releases all its cells. A key still near anywhere is never taken.
- **Proof:** `server/test/phasebudget.test.ts` "a key idle in all of its cells is given up for a
  region waiter" (failed before, passes now). Server only. Plane OT3-1762.
