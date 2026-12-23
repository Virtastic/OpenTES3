# 2088: a server that answers with the whole file made the page load whole archives into memory

- **Where:** `play/streamfs.js`, `rangeFetch` as `nearFiles` uses it (finding 2074). Page only. **Ticket:** OT3-3291. Not live: 2074 is not in the live build.
- **What the player would see:** with a proxy or a CDN that does not pass on `Range` (it answers 200 and the whole file instead of 206), entering a place loads up to sixteen
  archives at once from their first byte on; hundreds of MB of memory each, and the tab dies on a weak machine. Our own server and the live CDN answer 206, so nobody has it today.
- **Cause:** for a 200 answer `rangeFetch` makes room from the file's first byte to the end of what was asked. That was made for pieces of 2 MB, of which a few are under way.
  A near run asks for some KB far inside an archive, and what it kept was a view of the whole buffer: the count of the bytes held (`nearHeld`) knew nothing of it.
- **How it was found:** by reading 2166. In the simulated line 430 MB came for 4 MB.
- **Fix:** a near run that is answered with the whole file is given up at once. After three such answers in a row the rest of the place comes in pieces, as it always did.
- **Proof:** `server/test/nearwhole2088.test.ts` (fails without the fix: 430 MB for 4 MB). Not run in a browser.
