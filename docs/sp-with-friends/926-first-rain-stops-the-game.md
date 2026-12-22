# 926: the first rain, thunder, door or spell of a session stopped the game for its sound

- **Where:** `play/index.html`, what is fetched behind the boot's own data.
- **What:** the start fetches footsteps, the regions' winds and a few doors. Every other effect sound waited for the
  fill after the release, which takes the small files first at a quarter of the line: thunder came after 12 to 16 MB,
  rain after 24 to 35. A sound heard before that was read with the game stopped.
- **Live** (216 h to 2026-12-22): 7 reads over 0.3 s in 3 sessions, 3.9 s: heavy rain 1.5 s, thunder 0.6 and 0.3 s,
  rain, a heavy door, an alteration hit and a creature 0.4 s each.
- **Who:** the first session on a device, most on a slow line. **Severity:** low to medium.
- **Fix (OT3-2268):** the nine weather sounds, and doors, spells and items, 7 MB in all, are fetched right behind the
  boot's data and before the 18 MB of music. The loading screen waits for none of it.
- **Not covered:** a creature's own sounds (`Sound/Cr`) still come with the fill.
- **Proof:** `effectsoundsfirst.test.ts` takes the weather's sounds from the game's records; none was fetched there
  before. Not run in a browser. **Page only.** Live: `[sfs] slow read rain*.wav` and `thndr*.wav` go to zero.
