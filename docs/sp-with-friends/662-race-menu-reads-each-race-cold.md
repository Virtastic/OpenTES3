# 662: the race menu froze the game on each race the player tried

- **Where:** `play/index.html`, the lists fetched for a new character; `StreamFS.packed` in
  `play/streamfs.js` is new (the files inside the mounted archives, by name).
- **What:** the race menu opens on the Seyda Neen dock and draws every race, sex, head and hair the player
  clicks through. Argonians and Khajiit use a skeleton of their own. The class and birthsign menus show a
  picture for each entry. The pieces a new character fetches before the start were recorded with one race.
- **What the player sees:** the game freezes for 0.4-2 s on a click in the menu.
- **Live, 2026-12-10..22,** new characters at `-2,-9`, all `pf=0`: `Morrowind.bsa@16`, `@18` and `@20MB` (the
  beast skeleton and its animations) 4 to 6 sessions each, 5.6 s for one player; `@204MB` (Breton and
  Argonian bodies) 6 sessions; `@232MB` (Redguard and Wood Elf skins).
- **Reproduce:** `server/test/chargenfiles.test.ts` runs the page's list on a small archive.
- **Who:** every new character on the hosted data. **Severity:** medium.
- **Fix:** these files are fetched in the background while the ship is played, before the music and the
  splash screens: 12 pieces (24 MB) the boot does not have yet.
- **Proof:** the test failed first. Matching the pieces to the race menu is from the archive's contents and
  the cell, not from a recording. Not run in a browser. Page only: no engine rebake. OT3-1951.
