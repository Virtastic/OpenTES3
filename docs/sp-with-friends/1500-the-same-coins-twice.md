# 1500: after a reload in a busy moment the count of something was wrong

- **What the player notices:** they take, put, drop or get several of the same thing within a second or two, coins most of all, and the connection fails or the page is reloaded just
  then. Afterwards the number is off: now and then something they had is gone, now and then there is one too many.
- **Who:** anybody, rarely. **Severity:** high, for what is lost is lost for good.
- **Root cause:** a take reaches the server three times: the take itself, the page's report of the gain, and the pack. The server counts it once by keeping notes, and the notes did not know
  which take they belonged to.
- **Fix (OT3-2722):** each note belongs to one take and is spent once; a take still on its way is not saved with the session but lands in the record by itself; undoing a pickup and the record are written
  together. In `server/src/core/takesinflight.ts`, `opentakes.ts`, `playerstate.ts`, `worldstate.ts`, `server.ts`, `net/connection.ts`, `persist/playerstore.ts`; what was refused goes by findings
  [2163](2163-a-refused-take-whose-refusal-was-not-heard.md) and [2168](2168-put-down-and-gone.md).
- **Where only one can be had:** a take that is refused after its thing went on into another chest is refused there too: it is still where it was taken from.
- **Refused as well (ot3-january):** what a refused take never brought does not come back with a drop or put that was refused behind it; what was theirs before does (`leavingUndone` in `refusalheard.ts`). Open: one of two such moves in the same instant, with the page cut off before it tells its pack again, can still cost one; it needs several things to meet and has been seen by nobody.
- **Left:** in the same moment, while the server is still busy with the place, something used up may be counted until the pack is told once more.
- **Proof:** `everyplace1500.test.ts` counts the pack, two chests and both floors together after each story, then plays random ones; `undecided1500.test.ts`, `gift1500.test.ts`, `twoplayers1500.test.ts`,
  `giftandquest1500.test.ts`, `pickupdrop915.test.ts`. On the wire with a model of the page, not played. On ot3-january the tests have not run yet.
- **Needs:** a server rebuild.
