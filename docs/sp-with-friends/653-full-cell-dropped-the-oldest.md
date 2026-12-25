# 653: A full cell threw away the oldest dropped item, whoever's it was

- **Where:** `server/src/core/worldstate.ts` (`expireLitter`, caps of OT3-167).
- **What vanilla assumes:** what you lay down stays there.
- **What happened:** a cell keeps 500 dropped items, 100 per account. At 500 the oldest one went. In a
  busy town, or beside a few players who drop a hundred bottles each, that is the thing somebody laid
  down an hour ago for a friend. Its owner was told nothing.
- **Severity:** medium (an item gone for good; needs a very full cell; no case in 13 days of live log).
- **Fix:** room is made from the account with the most drops in that cell, its oldest first. The caps stay.
- **Proof:** `server/test/litterfair.test.ts` (failed before the fix); `objecttake.test.ts` (caps) passes.
- **Needs:** server rebuild only. OT3-1954.
