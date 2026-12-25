# 589: an invite to a friend who was still creating their character was lost

- **Where:** `server/src/core/social.ts` (`partyInvite` and the heartbeat), `play/index.html` (the party prompt).
- **What:** two friends start together. The first one out of the Census office invites the other to a party and reads
  that it was sent. The other one has no chat and no Social panel until creation is over, so the line about it went into
  a chat that was not on screen, and the invite was good for 2 minutes. Creation took 8 to 30
  minutes in nine of ten live cases (3.8 hours in the tenth). When they came
  out there was nothing: no line, and an answer would have been refused. A friend request survived, but was marked as
  told while nobody could see it.
- **How to reproduce:** two accounts; the first finishes creation and invites the second, who is on the ship or in the
  Census office; the second finishes creation more than 2 minutes later.
- **Who:** friends who start together. **Severity:** high for them: it is the first thing they try.
- **Fix (OT3-2009):** the server keeps an invite to somebody in creation (up to 2 hours) and tells them once, the moment
  their character exists; from then it is good for 10 minutes, since six welcome slides come first. The prompt that new
  players already get on the way out ("Looking for a party? Press O to open Social.") names whoever is waiting instead:
  "Ann invited you to their party. Press O to answer." Nothing was added to the HUD.
- **Proof:** `creationinvite.test.ts` (4 tests, all failing before). Not run in a browser.
- **Ships with:** the server part needs the server image; the prompt's words are page only.
- **Not changed:** an invite to somebody in creation in another copy of the world still has its 2 minutes.

**Game proof:** s2150 (not run by the harness yet). Its step ran on 2026-12-22 in two headless Chromiums against a
real server without a sim peer. Engine of e737b7183: B, out of creation more
than two minutes after the invite, read who had invited them and accepted; the party had two members. The fault was not put
back there.
