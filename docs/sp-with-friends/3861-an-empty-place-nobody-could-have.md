# 3861: in a full world after a restart, the place of somebody who had come back and left again was nobody's for up to fifteen minutes

- **Where:** `server/src/core/worldline.ts` (`InsideBefore.kept`).
- **What the player sees:** they wait in line as number 1 and the world stays "full", though places are free.
- **Who:** newcomers at a full world in the first fifteen minutes after an update or a crash. **Severity:** medium: they wait, nothing is lost. At the limit of 128 not seen live.
- **How it was found:** s2120 (28 December): a world for one, the first player back after the restart and gone again at 20:58:01, and the second still "number 1 in line" at 21:01:27 with
  nobody inside.
- **Cause:** finding [2780](2780-a-newcomer-after-every-update.md) keeps the place of whoever was inside at the stop for fifteen minutes, so that their page can load. It went on for those whose page had been back.
- **Fix:** who has been back once is on the list no more. If they drop, their reconnect ticket keeps the place for two minutes, as for everybody.
- **Proof:** `server/test/seats2780.test.ts` "3861" (failed before). s2120 has to pass on the final build. Server only.
- **Ticket:** OT3-3861.
