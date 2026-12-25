# 806: the Follow card did not come back after a reload

- **Where:** `server/src/core/social.ts` (`onJoin`, `offerAgain`).
- **What:** the party leader takes a strider, boat or guide. A friend's page reloads, or the connection drops and the
  page starts over, within the next minute. The Follow card is gone and nothing brings it back, so the friend is left
  behind. The same for a summon.
- **Cause:** the server keeps the offer for 60 seconds, but the card lives on the page. A rejoin sent the invites again
  and not this offer.
- **Live:** no case seen; the log does not record these offers. Found by reading the code.
- **Who:** a party member who reloads in that minute. **Severity:** low.
- **Fix:** a rejoin sends the card again while the offer stands. An offer that ran out, was declined, was used, or is
  from a party the friend has left stays gone.
- **Proof:** `server/test/partyfollowbusy.test.ts` "finding 806": the reload case failed before and passes after; three
  more pin when the card must not return. Server rebuild. OT3-2117.
