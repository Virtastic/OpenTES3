# 2864: invitations were not held back as trades are

- **Where:** `server/src/core/social.ts` (`spamRefused`).
- **What:** waits for the mend to be live; the words are on the ticket (OT3-3808).
- **Severity:** medium.
- **Fix (OT3-3808):** what 1836 did for trades and duels now holds for party, friend and fellowship invitations together: three without a yes in
  ten minutes, then a pause. A yes starts the count anew, friends are not counted.
- **Proof:** `amongpeople.test.ts`, `party.test.ts`: written, not run. Not played.
- **Ships with:** the server image alone.
