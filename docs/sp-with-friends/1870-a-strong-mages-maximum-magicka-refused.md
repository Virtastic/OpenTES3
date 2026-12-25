# 1870: the magicka maximum of a strong mage in enchanted gear was refused and flagged

- **Where:** `server/src/core/playerstate.ts` (`newBase`, the check `base_step`).
- **What:** the server believed a magicka maximum up to five times the bare Intelligence. The game's rule is the modified
  Intelligence times 1 + the race's + the sign's + the gear's multipliers. A High Elf under the Atronach has 4.5; with
  Intelligence 100 a ring of Fortify Intelligence 40 gives 630, over the 500. The Mantle of Woe adds five times the
  Intelligence for any race: 600 for a mage with no bonus at all. Putting such a thing on was refused as `base_step` and
  counted as an anomaly on the account; the claim is said again up to three times while the two sides differ.
- **Who:** strong mages: the Mantle of Woe, a High Elf Atronach with Intelligence raised by gear, one of the game's potions or a
  self-made "cast when used" item. **Severity:** medium (false flag). The simulator's own body wears the same things and
  says the same maximum shortly after, so the bar itself comes right.
- **How to reproduce:** Intelligence 100, no race or sign bonus, put on the Mantle of Woe while a simulator holds the cell.
- **Cause:** finding 1120 counted brewed potions only; worn gear and the game's own potions and spells were not looked at.
- **Fix (OT3-2981):** the content table now says what each potion, spell and enchanted item adds (`magickaRaises`); player-made
  items are read from their own record. Running effects count while they run, constant enchantments while the item is in the
  pack (the page says the maximum up to half a second before it says what is worn), two of a kind at most.
- **Proof:** `server/test/strongmagicka1870.test.ts`: four of its five tests failed before; one reads the retail files (skipped without
  them). Peer image rebuild, because the table is generated there; with an older table only player-made items count. No
  scenario has run.
