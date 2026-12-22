# 657: Some names that read as staff were not refused

- **Where:** `server/src/core/accounts.ts` (`characterNameProblemMsg`, `validUsername`).
- **What:** the refused words ("admin", "gm", "moderator", ...) were compared whole and one at a time. Two-word
  forms ("Game Master"), plurals ("Admins") and handles with digits behind the word ("admin1") passed.
- **Who is affected:** strangers who trust such a name. **Severity:** low.
- **Fix:** two neighbouring words are also read as one, a plural counts as the word, and a handle is read
  without the digits at its end. Names that only contain such letters ("Modryn", "Staffan") stay free.
- **Not covered:** a name already taken keeps its handle; staff can rename it.
- **Proof:** `server/test/staffnames.test.ts` (both tests failed before the fix).
- **Needs:** server rebuild only. OT3-2011.
