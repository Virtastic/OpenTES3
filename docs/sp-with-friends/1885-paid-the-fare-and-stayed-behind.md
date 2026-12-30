# 1885: a friend paid to follow, the line dropped, and there was no ride

- **Where:** `server/src/core/social.ts` `partyFollow`, `onJoin`, `onCellChange`.
- **What:** a friend answers the card "Follow". The server takes the fare and tells the page once where to go. If the line dies
  there, or the page is reloaded before the arrival, the friend comes back at the port they left, without the gold, and the offer
  is used up.
- **Why:** the fare is written at the server at once, the ride only sent. A free summon can be asked for again; a trip cannot.
- **Who:** parties with somebody on a slow line. Seconds, so rare; a strider costs up to a few hundred gold with followers.
  **Severity:** medium. Live build: not compared.
- **Fix (OT3-3049):** the server keeps the ride for 10 minutes, until it sees them arrive. Eight seconds after they are back
  on the line and still not there, the same card comes again with fare 0. Eight seconds, because a page that made the trip on a dead line
  says so in its first seconds (finding 1441). Not for another character of the account, nor once they left the party.
- **Proof:** `server/test/partyfollowbusy.test.ts`, "finding 1885" (failed before). Not played.
- **After the second look (OT3-3807):** the ride offered again was free, but when it ended without them the fare was gone: no answer in its minute, a
  no, the party over, a block, too long away, another trip taken instead. Now the fare goes back into the pack, once, in every one of these.
  What cannot be written at that moment is still owed when they are next back. A ride belongs to the character that paid for it.
  `partyfollowbusy.test.ts` and `trade.test.ts` (`OT3-3807`), red before. Not played.
- **Left:** a restart of the server in those minutes forgets the ride. The leader's own fare: finding 1441, "Left".
- **Needs:** the server image.
