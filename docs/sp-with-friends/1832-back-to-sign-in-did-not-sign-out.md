# 1832: "Back to sign-in" did not sign out, and a new sign-in left the last player's game in the tab

- **Where:** `play/launcher.html` (the character screen, the return from the sign-in).
- **What, three halves of one thing, for the next person in the same tab:**
  1. "‹ Back to sign-in" is the only way to sign out. It left the sign-in in the tab: front page, "Morrowind Online", and
     the last one's characters were there, with Play, Delete, "Download my data" and "Delete my account".
  2. The browser's Back from the sign-in page showed an empty page.
  3. If the last player had left the game by the address bar or the browser and not by Exit, their way back into it (for
     F5) stayed as well. It outlived even another person's sign-in: that person came Back to the game page and it started
     with the last player's sign-in and character.
- **How to reproduce:** sign in, "‹ Back to sign-in", front page, "Morrowind Online". For 3: play, type the front page's
  address, sign out, sign in with another account, open the history's game page.
- **Who:** a computer that is shared; one person with two accounts. **Severity:** high (somebody else's account).
- **Root cause:** nothing removed it; each key was written by a page that thought of one player only.
- **Fix (OT3-2962):** "Back to sign-in" empties the tab of the player: sign-in, way back into the game, resume key, chat,
  half-written letter, invite code. A sign-in with another account does the same first; the same account keeps its own. A
  character screen that the browser brings back after somebody else has signed in, or nobody is, starts afresh.
- **Not changed:** Exit goes to the characters and stays signed in, as before. A tab that is only closed can be opened again
  by the browser with everything in it: on a shared computer "Back to sign-in" is what signs out. The key itself is
  valid at the server until its time is over (24 hours); no copy is left in the browser.
- **Proof:** `wayin1711.test.ts`; all four ways in Chromium and Firefox with a stand-in server that lists each account's own
  characters, before and after. The game page ran without its engine; what the game leaves for F5 was put there by hand.
- **Ships with:** the page (engine image). The live build 8093645c has it.
