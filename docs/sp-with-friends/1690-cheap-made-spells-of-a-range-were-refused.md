# 1690: a made Light or Night Eye spell with a range was refused, and lost with its gold

- **Where:** `server/src/core/recordschema.ts`, the price floor of a made spell.
- **What:** the server asked at least `strongest magnitude x seconds / 100`. The window charges for the average of the weakest
  and the strongest magnitude and for the effect's own base cost, and that is 0.2 for Light and Night Eye. Light 5 to 20 for
  60 seconds costs 7 in the window; the server wanted 12.
- **Result:** the spell was cast and used until the player left. The record was never kept, so at the next login the spell
  was gone and the spellmaker's gold with it.
- **How to reproduce:** make Light, 5 to 20 points, 60 seconds, at any spellmaker; log out and in.
- **Who:** everyone who makes a cheap spell with a range. **Severity:** high (a paid thing is lost). Live build: has it.
- **Fix (OT3-2817):** the server works out the window's own price (`spellcreationdialog.cpp notifyEffectsChanged`,
  `spellutil.cpp calcEffectCost`) with the base costs of the content table, less one point for rounding. Without the table
  every effect counts as the cheapest. A spell made cheaper than the window would is still refused, now more exactly.
- **Proof:** `madespell1690.test.ts`: over 500 spells priced as the window does are accepted, too cheap ones refused; fails
  before. Not played. Server only. A spell already lost is not given back by this.
