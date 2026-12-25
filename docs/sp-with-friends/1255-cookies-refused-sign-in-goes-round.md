# 1255: a browser that refuses cookies went round the sign-in for ever

- **Where:** `server/web/play.js`.
- **What:** signing in needs one cookie. A browser told to block them came back from every try to "The sign-in did not
  come back to this browser tab. Sign in again from this page, in this tab.", which the player had just done.
- **Who:** players who block cookies and site data. **Severity:** low (few), but nobody could get past it.
- **Fix (OT3-2352):** the page says that this browser blocks cookies, for which site to allow them, and to reload:
  before the first try and after any refusal. Told by the storage that such a browser refuses as well
  (`navigator.cookieEnabled` stays true in Chromium).
- **Proof:** `signindoor.test.ts`; seen in Chromium with cookies blocked, before and after. Server rebuild only.
