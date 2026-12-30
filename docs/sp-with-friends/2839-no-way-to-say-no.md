# 2839: a friend request and a "come to me" could not be declined

- **Where:** the Social window, `server/src/core/social.ts`.
- **What:** a friend request had Accept and Block, a "come to me" only Accept. Whoever wanted neither had the card in front of them for seven
  days (the "come to me" for two minutes), or blocked somebody they only did not know well. A party invitation could always be declined.
- **Who:** everybody who is asked. **Severity:** medium.
- **Fix (OT3-3806):** Decline beside Accept. The card goes; the one who asked is not told, as with a party invitation.
- **Proof:** `amongpeople.test.ts`: written, not run. Not played. Live has it (read in `40fbfa0f6`).
- **Ships with:** the server image and the engine image. A page of before shows no button.
