# 1777: the assassin sent to your friend serves for yours, although you have left the party

- **Where:** `server/src/core/worldstate.ts` (a script's `ObjectSpawnRequest`).
- **What:** you lead a party and your friend's script places an assassin beside them. You leave the party, and the assassin stays with your friend. Your own
  script asks for yours within five seconds of the first: nobody is sent.
- **How to reproduce:** see the test.
- **Who:** the one whose world the party stood in, if the party ends in those five seconds. **Severity:** low (rare).
- **Root cause:** one actor does for a party whose scripts ask within five seconds, and the first ask is remembered under the world it was made in. Nothing
  looked whether whoever asked first still stood in that world.
- **Fix:** if they have parted from it, the next ask counts as the first. Inside a party one still does for all.
- **Proof:** `server/test/questmpassassin1777.test.ts` (real server; failed before the fix). Found by `questmpmix.test.ts`, seed 922. Server rebuild only. Not
  run in a browser.
- **Left as it is:** whoever logs in again within five seconds of their own ask and asks once more is still sent nobody new.
- **Ticket:** OT3-2959.
