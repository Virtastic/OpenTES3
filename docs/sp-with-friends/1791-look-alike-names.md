# 1791: a name that looks like a friend's, or like staff, was free to take

- **Where:** `server/src/core/accounts.ts` (`validUsername`, `setUsername`, `staffSetUsername`, `characterNameTaken`,
  `nameHeldInCreation`, `characterNameProblemMsg`).
- **What:** names were compared letter by letter. Over a head and in chat a capital I and a 1 read as an l, and a 0 as an o:
  "KaIdor" beside "Kaldor". The staff rule of finding 657 let "adm1n", "0wner", "AdminBob" and "TheGM" through.
- **Who is affected:** whoever trusts a name: friends asked for a loan or an invitation, newcomers. **Severity:** medium.
- **Fix:** a new handle or character name that looks the same as another player's is taken. A handle is read with its digits as
  letters, and its parts are read one by one for the words that mean a person with a say (admin, moderator, GM, staff,
  support). "Elia" and "Ella" stay two names, and "SystemShock" or "Badminton" stay free.
- **Not covered:** names already taken are kept; staff can change them (`/handle`, `/rename`). "rn" for "m" is allowed: too many
  honest names would clash. A handle its owner has given up is held for them only as it was spelled.
- **Proof:** `server/test/lookalike1791.test.ts` (three of four tests failed before the fix).
- **Needs:** server rebuild only. The live server has the fault. OT3-2928.
