# 2703: twice a second the scripts walked lists as long as the places seen

- **Where:** `actors.lua` `actors.tick`, the part done twice a second (browser); `objects.lua` `objects.mirror`, test images only.
- **What:** a page keeps every body the server leads until the object is gone, and it is not gone when its cell is left. Twice a second
  each was asked whether it is still valid, with a function made anew for each, and then all were counted in a second walk. In test images
  the scenarios' mirror (finding 711) also looked up the name of every object placed since the login: a creature is of none of the eight kinds
  it asks, so all eight were asked in vain, twice a second, for each.
- **How it showed:** s2414 on the release's test images (25 December): at the same spot, 13 people near, the scripts took 4.8 ms a frame after
  1 minute and 6.1 after 30 minutes of travelling, and 4.8 again on a fresh page. In that time the led bodies went from 41 to 750, and the creatures
  the simulator had placed from 26 to 418.
- **Cost, by reading, not measured:** the led bodies about 2 ms twice a second, 0.07 ms a frame, everywhere. The mirror 35 to 55 µs a placed
  creature, 0.5 to 0.8 ms a frame with 418 of them, **none of it in a release**. So a player's page should have risen by much less than the 1.3 ms of that run.
  `[mp] page lua:` of the measuring build (OT3-3600) has a row for each.
- **Who:** the first, everybody who travels far in one sitting. **Severity:** low; no wrong behaviour.
- **Fix (OT3-3615):** one walk that counts on its way and makes no function; in the mirror one question a thing, and no name looked up for an actor.
  What the page and the scenarios read is the same as before.
- **Proof:** the Lua runner (`run.lua`, finding 2703): the new checks pass by themselves and three of the four fail on the code of before, in a small excerpt run of 25 December.
  The whole runner has **not run** on it; not played, not measured.
- **Ships with:** the engine image, and the peer image (it reads the same scripts).
