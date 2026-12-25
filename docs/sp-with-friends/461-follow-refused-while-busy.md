# 461: the friend's "Follow" was refused because somebody was talking, and then the offer was gone

- **Where:** `server/src/core/social.ts` (`partyFollow`), `openmw/files/data/scripts/mp/social.lua`
  (`MP_PartyFollowPrompt`, `MP_SocialResult`), `play/index.html` (the follow card).
- **What:** when the leader takes a silt strider, boat or guild guide, each party member left behind has a minute to
  say Follow.
  - The leader steps off and greets somebody, or is attacked. The friend's Follow was refused, although the trip's
    landing spot is on record (finding 151). The talking half came with finding 302, which is not live yet; the
    fighting half is live.
  - Any refusal used the offer up, and the page takes the card away on click. A friend who clicked in the middle of
    their own talk or fight, or a few coins short, had no second try and had to make the trip alone.
  - A refused talk read "You cannot do that with this player."
- **Live:** no case seen in nine days of log. Found by reading the code.
- **Reproduce:** `server/test/partyfollowbusy.test.ts`.
- **Who:** any party that travels together. **Severity:** medium.
- **Fix:** a leader who is still there but talking, fighting or down no longer blocks the ride: the friend lands where
  the trip ended, as when the leader has gone on. A refusal that passes (the friend's own talk, arrest or fight, too
  little gold) keeps the offer for the rest of its minute, and the same card comes back with no second toast. The
  fare is taken once, with the ride. The refusal now reads "Not right now: finish what you are doing first."
- **Kept:** a friend is still never moved out of their own conversation, arrest or fight (finding 302, OT3-579). A
  summon still asks that neither side is busy.
- **Proof:** `partyfollowbusy.test.ts`: 3 of 4 failed before, 4 of 4 pass after. Lua runner "finding 461": 5 checks
  failed before and pass after. Not played in a browser. The server half works alone; the card needs an engine rebake.
  OT3-1899.
