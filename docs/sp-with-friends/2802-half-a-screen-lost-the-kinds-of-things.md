# 2802: in half a screen the inventory lost its last kinds of things and the search

- **Where:** `openmw_inventory_window.layout` (`Categories`), `InventoryWindow::adjustPanes`, `HBox` (`components/widgets/box.cpp`).
- **What:** All, Weapon, Apparel, Magic, Misc and the field to search stand in one row beside the figure. The row needs 383 units
  and never broke; what did not fit was cut away. The window opens with 260 units there in half of a 1920 screen (Misc and the
  search are gone), 194 in half of a 1366 one (Apparel too, but for a strip), 154 on an upright 1080x1920 screen (All and Weapon stay).
- **How to reproduce:** put the browser in half of the screen and open the inventory.
- **Who:** a game window beside another one, upright screens. Dragging the window wider brings them back. **Severity:** medium.
- **How found:** by calculating with the game's own font. Not seen.
- **Fix (OT3-3737):** what does not fit takes a second row, on an upright screen a third (in half of a 1366 screen the buttons
  are 12 units narrower for it); the list of things begins lower by that much. When less than one
  row of things would stay in view, it is as it was. With 383 units and more, on every maximised browser window, nothing changes.
- **Proof:** `server/test/narrowbag2802.test.ts`, written, not run. **Ships with:** the engine image.
