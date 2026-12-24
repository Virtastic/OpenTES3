# 1106: what you were typing in the trade window was wiped when the other one set their offer

- **Where:** `play/index.html` (`renderSocial`).
- **What:** both sides of a trade pick their items at the same time. When one pressed Set offer, the other's typed
  quantities went back to zero and the cursor left the field. The same happened when any friend walked into another cell, came
  online or left, or somebody joined the world, and to a name half typed into Add friend. The letter form kept its
  text but lost the cursor, so the next letters went nowhere.
- **How to reproduce:** open a trade with a friend; type 50 beside the gold without pressing Set offer; the friend sets
  an offer: the field says 0.
- **Who:** everybody who trades or adds a friend by name. **Severity:** high: the busier the evening, the more often.
- **Root cause:** the panel is built anew from the mirrored state on every change. The quantities and the name existed
  only in the fields that were thrown away.
- **Fix (OT3-2202):** the fields have names. Before a rebuild the page takes what was typed (and not yet set) and where the
  cursor was, and puts both back into the field of the same name. A trade with somebody else starts empty; a letter that
  was sent is not written again.
- **Proof:** `panelfields.test.ts` (4 tests, all failing before). In a browser: s2082, passed on `65b8c54f`, 24 December, 10:51 UTC (the other side sets an offer; a friend who changes cell is not in it).
- **Ships with:** the page only.
