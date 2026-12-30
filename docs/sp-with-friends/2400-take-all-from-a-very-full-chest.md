# 2400: "Take All" from a very full chest: the server never heard of all of it

- **Where:** `openmw/files/data/scripts/mp/outbox.lua`, the page's list of what the server has not confirmed yet.
- **What the player notices:** nothing at the time. Later the server's account of the chest and the pack is not what the player left.
- **Who:** a stronghold's store chest, the evidence chest of a thief with a long career (finding 1957). **Severity:** low: few chests are that full.
- **Root cause:** the page says one take for each kind of thing, all in the frame of the click, and a quarter of a second later one report for each. They wait in a list that is let out slowly, and
  a full list threw out its oldest entries: the takes.
- **Fix:** the list is long enough for one full chest, and when it is full the reports go first (the take credits its thing, and the pack is told behind the list); a reward's report stays. What waits
  for the list waits longer than it can take: the pack (finding 1417), the server for a page that is back (findings 1554, 1555), the friends' card of a trip. An Exit right after the click
  sends only as many at once as the server takes; a take left over was never made, a stage left over is said at the next login.
- **Not covered:** two such chests emptied within a few seconds.
- **Proof:** Lua runner "finding 2400"; `party.test.ts` "2400" for the card. Not run yet on ot3-january. **Not played.**
- **Played** on 26 December (s2380, 240001 to 240003): the record right in all three, before and after a new login. 240001 was red because the scenario looked before the page had told its takes; mended there.
- **Status:** fixed (OT3-3391). Engine rebake (client Lua) and server rebuild.
