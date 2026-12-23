# 1633: sixteen sign-ins that nobody finished locked everybody behind that address out for up to ten minutes

- **Where:** `server/src/auth/oidc.ts`, `MAX_PENDING_PER_ADDR`.
- **What:** one address may have 16 sign-ins under way. One counts until it comes back or ten minutes have passed, also when
  the tab was closed at the provider. The 17th was refused with "too many tries", and trying again did not help.
- **Who:** many people behind one address: a university, a mobile network, a LAN party. At five starts a minute it takes at least
  three minutes to fill. **Severity:** medium. Found by reading; not seen live. The live version has it.
- **Fix (OT3-2808, server rebuild):** the oldest of that same address goes, as the full table always did for the whole server. The bound
  of 16 stays, and nobody at another address loses anything.
- **Proof:** `server/test/http-bounds.test.ts`. It asserted the refusal before; that line now asserts the new rule and the bound.
