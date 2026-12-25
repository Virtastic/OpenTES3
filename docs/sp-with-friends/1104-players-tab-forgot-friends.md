# 1104: the Players tab offered "add friend" for a friend, and no "accept" for a waiting request

- **Where:** the Players tab of the Social panel in `play/index.html`.
- **What:** every player in the list had "add friend", also those who are friends already (pressing it answers that you are
  friends). Somebody whose friend request was waiting had it too instead of "accept", and the note under the name
  ("Friend", "Wants to be friends") never showed. Where the server lets friends inspect each other, the button was missing.
- **How to reproduce:** be friends with somebody who is online; Social > Players.
- **Who:** everybody with a friend online. **Severity:** low: the Friends tab has it right.
- **Root cause:** the rows read flags that the roster carried until OT3-76, when it became an id and a name.
- **Fix (OT3-2217):** the row looks the player up in the friends and requests the panel already holds. A request you sent is not
  known there; asking again is answered by the server as before.
- **Proof:** `playersrelation.test.ts` (2 tests, both failing before). Not run in a browser.
- **Ships with:** the page only.
