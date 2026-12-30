# 1542: a gift the page never heard of was lost when another of the same thing came out of a chest meanwhile

- **Where:** `server/src/core/owedgives.ts` (`owedArrived`, `settleOwedGives`), `server/src/core/playerstate.ts` (`handleItemAcquired`).
- **What:** the line is dead one way for a few seconds: the page does not hear the server, the server still hears the page. The server gives a
  ring (a friend's quest step, a helper's gold, a reward, staff). The page knows nothing of it, takes a ring out of a chest and says so. The server
  took that report for the gift, or saw as many rings in the pack as there had to be with it, and owed nothing any more. When the line broke, the
  ring was in no pack and in no chest.
- **Reproduce:** `server/test/giftunheard1542.test.ts`: the gift unheard, one taken out of a chest (and the pack told), the line gone or the server killed.
- **Who:** anybody whose line dies this way in the few seconds between a gift and the next look at the pack, and who takes the same kind of thing at that
  moment. Gold is the likely one. **Severity:** low: rare, but the gift is gone for good.
- **Not from 1500:** the same stories fail on a129e6b72, before the second step of [1500](1500-the-same-coins-twice.md).
- **Root cause:** a give was settled by any report of that kind of thing, and by a count. The server knew that the report was a chest's: the take is on the wire before it (finding 1500).
- **Fix (OT3-3168):** a report of what came out of a container settles no gift, and a gift still owed counts only on top of it.
- **Known limit:** a pack told five seconds or more after the gift settles it as before (finding 098: by then the page has it). A line that is dead one way for longer than
  that and still carries the page's words loses it.
- **Proof:** `server/test/giftunheard1542.test.ts`, 30 stories; 24 of them failed before. Not played in a browser. Server rebuild only.
