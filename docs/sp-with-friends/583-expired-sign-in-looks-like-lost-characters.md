# 583: an expired sign-in looked like lost characters

- **Where:** `play/launcher.html`: `runCharacterSelect`, `bootGame`.
- **What:** a sign-in lasts 24 hours. After that `/auth/characters` answers 401. The character screen read every
  answer without a list as "this account has no characters": the list was empty but for "New character", it tried to
  make one, and the only words were the server's own code, `sign_in_first`. With a busy server that refused the list
  but took the next request, it would have started a new character and gone straight into its opening.
- **How a player gets there:** a tab left open for a day, then "Morrowind Online", "Exit" or "Back to your
  characters".
- **Who:** returning players. **Severity:** medium (nothing is lost, but it looks as if everything is).
- **Fix (OT3-1932):** a 401 goes to the sign-in page, which already says "Your session has ended. Sign in again." Any
  other answer without a list says "Could not load your characters. Try again in a moment." and the button becomes
  "Try again". Play does the same: only a 401 counts as an ended sign-in.
- **Proof:** `charselect-expired.test.ts` (5 tests, 3 of the first 4 failing before). Page only. Not measured live: the
  server does not log these refusals.
