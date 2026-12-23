# 1921: after an image rollback the strongest potions are gone from the pack

- **Where:** the live build `8093645c`: `core/recordschema.ts` (bounds), `core/m7.ts` (`onJoinWorld`, `deliverRecords`), `global.lua`
  (`restoreTick`). Nothing in this release is wrong; it is the price of going back.
- **What:** the release lets a player brew and enchant past the old bounds (1120: magnitude over 100, longer than 1440 seconds; 907: a charge over
  400). The old server keeps such a record on disk, and gives it to nobody. Its page waits 8 seconds for it at the login, puts the pack back
  without the potion and then tells the server what is in the pack. From then on the potion is gone, also when the release is back.
  - An enchanted thing is only told without its magic. It stays, and the magic returns with the release.
  - A map note over 256 characters is cut to 256 by the old page and saved again so.
  - The Strength and Endurance a cured Corprus leaves (1782) are stored as a count the old page does not know; it reports none, and the count goes.
    The old page's own lines, run in Lua on such records: a count alone (`k` without `w` and `next`) is taken for no disease, nothing is set on the
    engine and nothing worsens; `w` and `next` beside a `k` are read as ever.
  - Two fields that came in on 12-23: `paid` beside a death (1841) stays where it is and the old server does not read it, so a killer who was handed the
    quest's thing finds it on the body too, as on the live build today. A killer's body that may now lie 14 days (1840) is not swept at the start or at
    a login; the old server drops it when that killer opens it after 6 hours. It hides such bodies after a login, except those a script enables.
- **How to reproduce:** new server: brew a potion of 4000 seconds. Old images on the same data: sign in.
- **Who:** good alchemists, and nobody else; only those who sign in while the old images run. **Severity:** medium, only after a rollback.
- **Fix:** none is possible in the old build. `server/tools/after-rollback.mjs` gives it back when the release is on again: it compares a copy of
  `players.db` made at the rollback with the file as it is now. A potion comes back only if none of it is there now, a stat only if
  it is exactly 110 now, a note only if it is exactly what the cut left, the Corprus count only if there is none now. The server must be stopped for both steps. Nothing new runs at a login. The commands are
  in `docs/RELEASE-2026-12-25.md` 5.6.
- **Also:** the rehearsal was red, because the stored field `leftOn` (1721) was not in its fixture. The old build leaves it alone, and it waits for
  the release: what somebody had laid on a body that stood up again is not on the body while the old images run.
- **Proof:** `server/test/upgraderehearsal.test.ts`, "live build put back on what this one wrote": the real `8093645c` gives out the plain potion and
  neither of the two others, and the release gives out all three again. And "live build put back, and the release again": the tool on what the old
  build left, with one who had also drunk, sold and rewritten things, one who stayed away and one deleted since; applied twice, the second time finds nothing. What the old page does with the pack is read, not run.
