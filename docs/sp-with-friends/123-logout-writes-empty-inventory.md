# 123: every logout wrote inventory: [] onto a doc without one (OT3-1587)

- **Where:** `server/src/net/connection.ts`, in the logout flush, where finding 098 (OT3-1552) added
  the owed-gives fold.
- **What:** `foldOwedGives(player, (doc.inventory ??= []))` ran on every logout. A character doc with
  no inventory gained `inventory: []`, even when nothing was owed.
- **How it was found:** the stability pass. `upgraderehearsal.test.ts` "alternative order" failed:
  the main path's step-E logins left `inventory: []`, and the path without logins did not.
- **Who is affected:** no reader treats an absent inventory differently from an empty one, so no
  player sees any harm. The fault is that a logout wrote a field it did not change.
- **Severity:** low.
- **Fix:** the fold runs only when `owedGives` is non-empty. `owedgives.test.ts` pins the guarded
  form and rejects the unconditional one.
- **Proof:** upgraderehearsal passes 12 of 12; owedgives passes 4 of 4. Needs a peer rebuild (server
  code).
