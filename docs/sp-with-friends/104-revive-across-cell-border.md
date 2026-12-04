# 104: no revive prompt for a friend downed just across an exterior cell border

- **Where:** `openmw/files/data/scripts/mp/downed.lua` (`pickPrompt`, `cancelCause`).
- **What:** the client took "in range" as the same cellKey plus 150 u. A friend who fell a metre away across an
  exterior border (Seyda Neen, Balmora and Vivec straddle one) showed no "revive" prompt, and a hold already running was
  cancelled `too_far` the moment either player stepped across. The server (`core/downed.ts` `inRange`) already accepts
  neighbouring exterior cells, so only the client stood in the way; the friend bled out beside you.
- **Reproduce:** B downed at (8150, 0) in 0,0; A stands at (8200, 0) in 1,0 facing B: no prompt.
- **Who:** any party reviving outdoors near a border. **Severity:** medium (a death a friend could have prevented).
- **Root cause:** a cell key compared for equality where "the same coordinate space" was meant.
- **Fix (OT3-1560):** `shared.cellsVisible` (the Lua twin of `movement.ts` `cellsVisible`: the same cell, or neighbouring
  exterior cells) in both checks; the 150 u distance still decides. Interiors unchanged. Engine rebake needed.
- **Proof:** Lua runner, "OT3-294 revivers' client": the finding 104 checks; the old "a different cell" case (which
  asserted the bug with 1,0 at the same coordinates) now uses an interior and an exterior two cells over.
