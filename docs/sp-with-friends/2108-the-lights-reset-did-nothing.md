# 2108: Options, Lights, Reset: Yes did nothing

- **Where:** `openmw/apps/openmw/mwgui/settingswindow.cpp` (`onLightsResetButtonClicked`).
- **What the player sees:** they change the lights, press Reset, answer Yes. The box closes and every slider stands where it stood.
- **How to reproduce:** Options, Video, Lights: move a slider, Reset, Yes.
- **Who:** everybody in the browser, alone and online. **Severity:** low: each slider can be put back by hand. The line is in the live version too.
- **Root cause:** the desktop waits for the answer inside the call that asks. The browser shows the box and goes on: the answer
  was read before it was given, and "not answered yet" counts as No.
- **Fix (OT3-3209):** asked with the same Yes and No box as the resolution and the key bindings in that window, which calls back on Yes.
- **All other questions of that kind** were read (table in [movies-and-other-stops.md](movies-and-other-stops.md)): the two of a loaded save were mended
  before (OT3-608); the notes that a change needs a restart ask nothing.
- **Proof:** `webgpupins.test.ts`, 2108 (the wiring; fails on the old source); C++ syntax gate. Not pressed in a game.
- **Needs:** an engine rebake.
