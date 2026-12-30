# 819: Nchuleftingth's wall was back after a relog, and its crank "seems to be stuck"

- **Where:** `server/tools/scan-quests.mjs` (`poseLocals`); Morrowind.esm `nchulfetingthRight` (Test of Pattern).
- **What:** the right crank moves a wall off the way between the upper and the lower levels. After a relog, or a restart of the
  sim peer with script classes on, the wall was there again and the crank said it was stuck. Going out of the room and
  coming back opened the way.
- **Cause:** the crank remembers it is done (`doOnce` 2) and hides the wall when the player comes in. The wall's place is
  not saved. The memory is, but it arrives after the moment of coming in, so the wall was not hidden on that visit.
  Finding 187 left this script alone because it hides something, which it took for a lasting effect.
- **Live:** not looked for.
- **Reproduce:** `server/test/menuwaits.test.ts` on the retail script (failed before: the memory was filed).
- **Who:** everybody who comes back to a crank they have used. **Severity:** medium. (Wrong here until 25 December: "there is a way out on both sides of the wall". There is none behind it: [2761](2761-one-wall-for-everybody.md), which also keeps the crank's memory again.)
- **Fix:** a block that only hides what the script itself has moved is no lasting effect, so the memory is not kept, old ones
  included. The crank then works again.
- **Kept:** compared over every script of the three masters: no other one changes.
- **Proof:** the test. The order of the two moments is read, not played. Peer rebuild (tables). OT3-2506.
