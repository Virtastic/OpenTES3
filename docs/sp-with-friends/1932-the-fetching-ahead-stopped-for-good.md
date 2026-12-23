# 1932: the fetching ahead could stop for the rest of the visit

- **Where:** `play/streamfs.js`, `prefetchFiles` in the worker. Page only. **Ticket:** OT3-3068.
- **What a player sees:** at some point after a door, a journey or the start nothing comes ahead any more. Every new thing is then read with the game
  stopped, until the page is loaded again.
- **Cause:** a place being entered is fetched by four lanes. How many may work depends on the measured speed of the line, and the rule went by the
  lane's number: with room for one piece only lane 0 may. When lane 0 had run out of work and had ended, and a model fetched by another lane
  then named its textures, no lane was allowed to fetch them. The request never ended, and everything in the background waits until
  no such request is open. Only a later fetch that measured the line as faster could free it.
- **When:** a line measured under about 5.6 Mbit/s at that moment. A fast line can be measured so too, after some small files: it happened on 60 Mbit/s.
- **Seen:** in Chromium on a busy laptop, with the page as it was. One run with the worker's state recorded: from then on no request, all four lanes idle, the
  request open to the end. Another run, not recorded, looked the same: 0 MB in the 58 s of the intro, where the others fetched 41 and more.
  That is two of four runs of the old page, none of six of the new one, which has the same fault and asks for fewer pieces there.
- **Who:** everybody, most on a slow line. **Severity:** high. The live version has it.
- **Fix (OT3-3068):** what counts is how many pieces are under way, not which lane asks.
- **Proof:** `server/test/texturelane1932.test.ts`, the real worker on a line of 2, 4 and 5 Mbit/s (all fail on the old page: the
  request never ends). The other tests of the reader pass. Not run again in a browser: the stall comes in about every other run.
