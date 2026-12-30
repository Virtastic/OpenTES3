# 1559: a pickup in the moment of a restart, and a quest's gift just after a drop that cost one like it

- **Who:** everybody. **Severity:** low, all three: a moment of a second or less, on a slow or dying line.
- **First:** a pickup in the moment of a restart.
- **Second, the reward.** A ring is dropped, and in the same second a quest line gives one like it while the server is slow. After the next login one ring is missing. *Why:* the pack told next holds as many as before; the server
  took the gift for the dropped ring come back, and then took another off the record for the drop.
- **Third, clicked back.** With a container's window open a dropped thing is clicked back into the pack before the server has named it (finding 074). *Why it was lost:* the pack told with it stood for the pickup that follows, the drop
  took it off the record, and the pickup then added nothing. A page that had told its pack said nothing more; after the next login the thing was gone.
- **Fix (server):**
  1. `PlayerDoc.undoneTakes` (`opentakes.ts` `rememberUndone`): such a pickup is settled once, over a restart too. A move of the content list moves its key.
  2. `playerstate.ts` `noteLeft`: a gain whose source the server knows (a quest's line, a gift, a container, a thing of the game's files) is no dropped thing come back. One of unknown source still is.
  3. `refusalheard.ts` `leavingBack`: such a return is written down with the drop it belongs to; when that is decided, the pack's gain no longer stands for the pickup to come. A drop refused after it gives nothing back twice.
- **Earlier attempt:** d074f28b3, withdrawn before Christmas (2164, section 2): its first half made two rows worse, its second counted every gain as known.
- **Not mended, seen while reading:** a boat or strider fare paid while the destination is still loading is gone if the page or the server goes there: the traveller stands at the old port without the fare.
- **Proof:** `bunched1559.test.ts` (not run yet), and the table of finding 2164 (groups `native` and `bunch`). Played on 26 December (s2380, 155901: one of eight pickups was open as the server stopped, and all eight were there once; s2022: PASS). **Needs:** the server image.
