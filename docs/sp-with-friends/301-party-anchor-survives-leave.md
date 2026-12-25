# 301: a synced anchor who leaves becomes the anchor again when re-invited

- **Where:** `server/src/core/social.ts` `partyLeave` (also reached by `partyKick`) (OT3-1747).
- **What:** the leader synced the party to member B (`PartySync`), B left or was kicked. The
  party row kept `anchor = B`; `phaseAnchorOf` skips a non-member so the party fell back to the
  leader, but when B was invited back later the whole party was silently lined up on B's quest
  progress again (every follower's world shifted) without the leader syncing.
- **Reproduce:** `server/test/partyedges300.test.ts` (finding 301 test).
- **Who:** parties that use sync; severity low.
- **Fix:** `partyLeave` clears the anchor when the leaver is the anchor. Peer (tier2) rebuild only.
