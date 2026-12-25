# 2079: the viewing distance slider went to ten cells, and the page used the saved value at every start

- **Where:** Options > Video > Detail, `openmw_settings_window.layout` `LargeRenderingDistanceSlider`; `play/index.html`
  (the mount of the player's store). Online and in single player.
- **What:** the slider ended at 81920 units on every machine. The highest tier plays at 24576, the lowest at 8192.
- **How much that is** (counted with `gridloadcells.hpp`, the list of cells one load reads, near Seyda Neen, at the page's
  field of view): 9 cells at 8192, 21 at 12288, 38 at 16384, 80 at 24576, 240 at 40960, **960 at 81920**, which is the whole
  island. The prefetch names 256 at most, so the rest are reads for which the game stands still.
- **Who:** a player who pulls the slider to the right to see further. The value is saved for good and wins over the tier's at
  every later start, so a tab that dies of it may die at each start. The way back, `?resetcfg=1`, is told to nobody, and it
  drops every other choice as well. Online the distance steps down by itself when frames are slow, but not below half of the
  chosen value (`viewdistctl.lua`).
- **Severity:** medium.
- **Fix (OT3-3171):** the slider ends at the highest tier's distance (engine data, both copies of the layout). The page cuts a
  value saved before to the same number. When the browser killed the last run of the same game while it was on the screen
  (finding 1211's record), a saved value above this machine's tier is dropped and the tier's own is used. A distance some tier
  has is never changed otherwise, and what a tier writes at the start is not in that file.
- **Proof:** `server/test/viewdistancecap2079.test.ts`: slider, page and highest tier are one number. Not played: no run has
  shown a tab dying at 81920; the cells are counted.
