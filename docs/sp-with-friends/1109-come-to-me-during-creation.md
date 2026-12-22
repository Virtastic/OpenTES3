# 1109: "invite" sent to a friend who was still creating their character was lost

- **Where:** `server/src/core/social.ts` (`invite`, `drainInvites`, `onCreationDone`).
- **What:** a friend's row has two ways to ask them over: "invite" (come and stand next to me) and "invite to party". Finding
  589 made the second one wait for a friend in character creation. The first one, the first button in the row, still had two
  minutes and was told into a chat that is not on screen until creation is over. The sender read "Invitation sent."
- **How to reproduce:** two friends; one is in the Census office; the other presses "invite" on their row; creation takes
  longer than two minutes.
- **Who:** friends who start together. **Severity:** medium.
- **Root cause:** 589 covered party invites only.
- **Fix (OT3-2248):** the same rule: kept while they are in creation (up to two hours), told once when their character
  exists, good for ten minutes from then. To anybody else it is as short as before.
- **Proof:** `creationinvite.test.ts` (the 1109 test, failing before). Not run in a browser.
- **Ships with:** the server image.
