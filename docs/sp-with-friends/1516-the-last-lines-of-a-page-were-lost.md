# 1516: the last log lines of a page that reloads after a graphics failure could be lost

- **Where:** `play/index.html`, `__omwShipLog` (the sender of `/clientlog`).
- **What:** the page sends its log every 5 s and once more when it goes away. Three holes, all worst at the
  moment a card is lost:
  1. The last send did nothing while an earlier one was still on its way. The lines queued since are the ones
     that say why the page reloads.
  2. A browser refuses more than 64 KiB of such "keep alive" posts at a time and the server refuses a larger
     post. A burst of long error lines went over it, and the whole batch was gone.
  3. A batch that never got out (offline, the computer just awake) was thrown away.
- **What the player sees:** nothing; we cannot read why their page reloaded. **Severity:** medium, as the live
  log is all we have of a player's card.
- **How found:** by reading; how often it happened live is not known.
- **Fix (OT3-2761, page only):** a page that goes away sends in any case, the newest lines first to have room;
  a batch is at most 28,000 characters, so two fit; a batch that did not get out goes with the next one. The
  queue is bounded as before (400 lines) and says how many it dropped.
- **Proof:** `server/test/shiplog1516.test.ts` runs the page's own code: 3 tests, all failed first. Not run in a
  browser.
