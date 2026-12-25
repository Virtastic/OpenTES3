# 1254: two sign-ins under way in two tabs cancelled each other

- **Where:** `server/src/auth/routes.ts` (the state cookie).
- **What:** the cookie that ties the provider's answer to the browser held the latest sign-in only. With two tabs at
  the provider, the first to come back was refused and cleared the cookie of the other, which was then refused too.
  The page tries a refused one again by itself, once, which did the same to the other tab once more: both went back to
  the provider.
- **Who:** anybody who opened the page twice. **Severity:** medium. Live (12 days): 3 sign-ins came back without their
  cookie, from 3 visitors; which of the possible reasons it was (Back after a refusal is another) the log cannot say.
- **Fix (OT3-2351):** one cookie per round trip, named after its state. The value is still the whole state, compared
  as before, used once, gone after ten minutes; a link pasted into another browser is still refused.
- **Proof:** `auth.test.ts` (both orders, failing before; and four ways to misuse it, refused); seen in Chromium before
  and after. Server rebuild only.
- **Checked beside it, no defect:** Back from a refusal to the provider and picking the account again (the page tries
  once more by itself); a server restarted while somebody is at the provider (the same silent retry; the round trips
  under way are in memory only).
