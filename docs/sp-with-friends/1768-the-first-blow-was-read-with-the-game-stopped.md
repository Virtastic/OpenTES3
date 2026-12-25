# 1768: the sounds of the first blow and of the first creature were read with the game stopped

- **Where:** `play/index.html`, the lists fetched after the boot's data. Left open by [926](926-first-rain-stops-the-game.md).
- **What:** a sound is read when it is first played. 926 fetches those of weather, doors, spells and items early. A miss, a swing, a fist, a hit
  on armour, a wound, drowning, diving and a torch put out were on no list, and neither were the voices of the creatures. Only the slow fill after the
  start brought them, small files first: half of the creatures' files come after 124 MB of it.
- **Who:** everyone, in the first fight of a session on a device that does not hold them yet. **Severity:** medium.
- **Live** (13 to 22 December): none of these is among the 7 sound reads over 0.3 s. They are small (10 to 60 KB), so each costs about one round
  trip, 0.1 s on the usual line, several in one fight. Found by reading the lists, not by a complaint.
- **Fix (OT3-2875, page only):** the 13 kinds of sound of a blow (0.4 MB) are fetched with 926's. The creatures' voices (13 MB) come in idle time,
  one file at a time, behind everything the scene asks for and behind the spell effects, summons and gear of [928](928-own-new-gear-stops-the-game.md) and 929
  (mode 9; the first version put these 200 files in front of them, and a piece of theirs costs far more); `?idleahead=0` drops them. A silt strider's were fetched already.
- **Not covered:** the werewolf's voices (2.6 MB) still come with the fill.
- **Proof:** `effectsoundsfirst.test.ts` looks up the names the engine plays in the retail records. Not run in a browser.
