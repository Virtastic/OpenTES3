# 099: a picked plant regrew on the world clock, not the picker's own

- **Where:** `server/src/core/worldstate.ts` (`expireOrganicViews`, container open and take/put).
- **What:** OT3-380 gives each character their own view of a picked organic container (a plant),
  dropped after 30 game days so it regrows. The 30 days were measured on the WORLD clock. A rest or
  wait moves only the character's personal clock (OT3-108), so a player who rested 30 days by a
  picked plant saw it still empty, unlike single player (monthly refill on the player's calendar).
  Worse, once stamps are personal, another opener's pass on the world clock would see a friend's
  stamp "far ahead" and drop their view at once.
- **Reproduce:** pick a comberry bush, rest 24 h thirty times, open it: empty.
- **Who:** every player who rests or waits (all of them). **Severity:** low.
- **Fix:** views are stamped and judged on the owner's personal clock (world + `timeOffsetHours`);
  other characters' views are judged on the world clock (never ahead of theirs: never early) and the
  "far ahead" reset applies only to the opener's own view. Test: `server/test/organic-refill.test.ts`
  (fails on the old code: B's view dropped by A's open). Peer-side server only (no rebake).
