# 1921: after an image rollback the strongest potions are gone from the pack

- **Where:** the live build `8093645c`: `core/recordschema.ts` (bounds), `core/m7.ts` (`onJoinWorld`, `deliverRecords`), `global.lua`
  (`restoreTick`). Nothing in this release is wrong; it is the price of going back.
- **What:** the release lets a player brew and enchant past the old bounds (1120: magnitude over 100, longer than 1440 seconds; 907: a charge over
  400). The old server keeps such a record on disk, and gives it to nobody. Its page waits 8 seconds for it at the login, puts the pack back
  without the potion and then tells the server what is in the pack. From then on the potion is gone, also when the release is back.
  - An enchanted thing is only told without its magic. It stays, and the magic returns with the release.
  - A map note over 256 characters is cut to 256 by the old page and saved again so.
- **How to reproduce:** new server: brew a potion of 4000 seconds. Old images on the same data: sign in.
- **Who:** good alchemists, and nobody else; only those who sign in while the old images run. **Severity:** medium, only after a rollback.
- **Fix:** none is possible in the old build. The runbook says it plainly (`docs/RELEASE-2026-12-25.md` 5.6, `docs/OPS-RECOVERY.md` 8), with the way to
  give the potions back afterwards.
- **Also:** the rehearsal was red, because the stored field `leftOn` (1721) was not in its fixture. The old build leaves it alone, and it waits for
  the release: what somebody had laid on a body that stood up again is not on the body while the old images run.
- **Proof:** `server/test/upgraderehearsal.test.ts`, "live build put back on what this one wrote": the real `8093645c` gives out the plain potion and
  neither of the two others, and the release gives out all three again. What the old page does with the pack is read, not run.
