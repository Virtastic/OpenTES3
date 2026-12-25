# 1123: the health of a level-up was rounded at the next login

- **Where:** `openmw/files/data/scripts/mp/identity.lua` (`snapDynamic`).
- **What:** a level gives a tenth of Endurance in health, so 4.3 at Endurance 43. The client told the server the maximum as
  a whole number, and the next login gave that number back. Each level lost or gained up to half a point for good.
- **Reproduce:** nine levels at Endurance 43 with a login after each: 81.0 health, not 83.7. At Endurance 46: 90.0, not 86.4.
- **Who:** everybody whose Endurance is not a multiple of ten; most those who play one level a session. **Severity:** low.
- **Fix (OT3-2218):** the health maximum is sent in tenths. Magicka and fatigue stay whole: the engine works them out again
  from the attributes. A full bar is never declared above its maximum.
- **Not repaired:** the points a character already lost; the record does not say how many.
- **Proof:** Lua runner, "finding 1123": 4 of 5 checks failed before. `server/test/levelhealth1123.test.ts` pins that the
  server keeps the tenths (it did before too). Engine rebake. No scenario has run.
