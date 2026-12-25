# 1121: every login took magicka from a drained character, and gave some to one wearing a Fortify Intelligence ring

- **Where:** `server/src/persist/playerstore.ts` (`repairBases`, logged as `players.bases_repaired`).
- **What:** with a Drain Intelligence running (a disease, a potion's side effect), a full magicka bar was half empty after
  a login, and halved again at the next one. With a Fortify Intelligence ring on, a half-empty bar was fuller after each
  login. Fatigue did the same with Strength, Willpower, Agility and Endurance.
- **Reproduce:** Intelligence 60 with 30 of it drained, magicka 30 of 30: 15 of 30 after one login. Intelligence 60 with a
  +20 ring, magicka 40 of 80: 53 of 80.
- **Who:** anybody who logs in with such an effect or item on. The live log of 216 hours has 15 such repairs; the numbers of
  14 of them, all of one character, fit a Fortify of 10 points. **Severity:** medium.
- **Cause:** the saved maximum has the drain or the ring in it. The login puts it back to what the plain attributes make,
  and left the current value alone. Then it puts the effect back on, and the engine keeps the share of current to maximum.
- **Is the repair itself right?** For the maximum, yes: the effect or the ring raises or lowers it again right after, and at
  level 1 the health follows from the attributes. Only the current value was wrong.
- **Fix (OT3-2191):** magicka and fatigue keep their share of the maximum when the login moves it. Health is not scaled.
- **Changed on purpose:** the test for an old v1 defect (`persistence.test.ts`, a maximum saved from the boot template)
  expected 30 of 30 from a saved 30 of 50; it is 18 of 30 now.
- **Proof:** `server/test/barsratio1121.test.ts` failed before. Its tests apply the engine's rule as read in
  `creaturestats.cpp`; no engine ran. Server rebuild only. No scenario has run.
