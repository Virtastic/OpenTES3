# 1923: a login was taken for a heal or a spell

- **Where:** `openmw/files/data/scripts/mp/identity.lua` (`applyPhase2`, `trackLocalChange`).
- **What:** the page measures its own heals and spends from one frame to the next, and the server puts them on the character. A login
  writes the stored bars over the start character's, with nothing measured in between, and the first measurement after it took the
  difference for a heal or a spent spell. Less magicka than the start character has: that much was taken off again at each login (18 of 30
  became 6, the next login 0). More health than it: that much was added (59 of 67 became 67). On the live build a mage with 60 of 250 and a
  start character with 50 got 10 on top. Since finding 1129 the new maximum counts as well, and the same mage lost all 60.
- **Reproduce:** cast until your magicka is half gone, log out, log in at once.
- **Who:** everybody who logs in with a bar that is not full, whenever the simulator reports the body before the page has said its first bars.
  A report between the record and the page's write hid it for small characters. **Severity:** high: magicka gone at a login, or a free heal.
- **Cause:** the frame-to-frame measurement was not started afresh after the restore, as it is after a resurrection (`rebaseBars`).
- **Fix (OT3-3109):** it is. What was measured before is dropped, and the first two frames and 0.3 s after the restore are not measured.
- **Proof:** scenario s2085 on 60271e3a found it (VERDICT 1121: magicka 8 of 40 for 24; VERDICT 1126: health 87.3 for 79.46). The Lua block
  "finding 1923" gives the same numbers without the ring and the power (6 of 30, 67 of 67); six of its ten checks failed before, five with
  the live build's scripts. Engine rebake. s2085 has not been played with the fix.
