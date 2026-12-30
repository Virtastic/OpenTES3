# 2830: a banned player was told the reason once and never how long

- **Where:** `server/src/persist/banstore.ts`, `core/admin.ts`, `net/connection.ts`, `server.ts`, `auth/routes.ts`; the sign-in page
  `server/web/play.js`.
- **What:** the end of a timed ban was told to nobody but the staff. Whoever was banned for a day read "You are banned from this world"
  and the reason, once. After a reload the game asked for a new sign-in, and the sign-in page said only "This account is banned from this
  server." The permanent mark on the account was asked before the list of bans, so an account banned for good read "Account is banned" in
  place of the reason. A banned internet address, which can hit a whole household, was not told where to appeal.
- **How to reproduce:** ban an account for an hour from the operator's page; read the box; reload; sign in again.
- **Who:** banned players, and whoever shares a banned address. **Severity:** medium.
- **Fix (OT3-3748):** the box names the reason, the end ("The ban ends on 2026-12-26 at 14:05 UTC") and where to appeal, at the ban, at
  every later try and for an address. The sign-in page says until when, in the player's own time. Only the time stands in the address of
  that page, never a text, so nobody can put words into it with a link; the reason is therefore not repeated there.
- **Left as it is:** the sign-in page names no contact. `[moderation] appealContact` is told to banned players only, not published.
- **Proof:** `banwords2830.test.ts`, `signindoor.test.ts`, `auth.test.ts`: written, not run. Not played.
- **Ships with:** the server image, and the sign-in page in it. After 1 January.
