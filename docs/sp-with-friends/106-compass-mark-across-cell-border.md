# 106: no compass mark for a party friend standing just across an exterior cell border

- **Where:** `openmw/files/data/scripts/mp/partyui.lua` (`M.marks`, the party compass strip).
- **What:** a standing party member was marked only when their cell key equalled ours, so a friend a metre away
  across the Seyda Neen, Balmora or Vivec border had no mark, while the frame and the server (partyNear) counted them
  as together. Downed marks already crossed exteriors.
- **Reproduce:** A in -2,-9, B in -1,-9 beside them, in a party: B's compass strip shows no A.
- **Who:** parties outdoors near a border. **Severity:** low.
- **Root cause:** same cell used as proximity (the audit of findings 103-105, extended to the rest of the client Lua).
- **Fix (OT3-1562):** `M.near(r.cell, myCell)` (same cell, or neighbouring exteriors; exterior x/y are world-wide so the
  bearing holds).
- **Proof:** Lua runner "finding 106"; harness s1551 (unrun). **Needs:** an engine rebake.
