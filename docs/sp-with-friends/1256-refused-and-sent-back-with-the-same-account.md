# 1256: refused, and sent back with the same account

- **Where:** `server/src/auth/oidc.ts` (`start`), `server/web/play.js`.
- **What:** Discord sign-in asks for no screen once the player has agreed (`prompt=none`), and Google was asked for
  nothing special. After a refusal that was about which account it is (no invite code because it is not the account
  they play with, an e-mail that is not verified), the next press could go straight through with the same account.
- **Who:** returning players with more than one account at a provider. **Severity:** medium. Live (12 days): 7 visitors
  were refused exactly three times in a row for a missing code, 5 exactly twice; why, the log cannot say.
- **Fix (OT3-2363):** after such a refusal the next try asks the provider to ask (`select_account` at Google, `consent`
  at Discord, both as their documentation gives them). Everybody else keeps the single click.
- **Proof:** `auth.test.ts` (the address the browser is sent to), `signindoor.test.ts`, both failing before. Not tried
  against the real Google and Discord. Server rebuild only.
