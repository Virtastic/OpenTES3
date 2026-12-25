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
  by the browser with everything in it: on a shared computer "Back to sign-in" is what signs out. No copy of the key is
  left in the browser, and since 1837 the server ends it too.
- **Proof:** `wayin1711.test.ts`; all four ways in Chromium and Firefox with a stand-in server that lists each account's own
  characters, before and after. The game page ran without its engine; what the game leaves for F5 was put there by hand.
- **In a game run:** s2147 has a beat: two accounts in one tab, against a stand-in server (1 and the sign-in with another account; not 2
  and 3). The beat alone, in Chromium: passes on today's page, fails on the page before the fix. It passed in the harness on 2026-12-23 (build 65b8c54f, WebGPU, first attempt).
- **Ships with:** the page (engine image). The live build 8093645c has it.

## What the browser keeps, and whose it is (23 December 2026)

| What | Whose | What the next person gets |
|---|---|---|
| Sign-in, way back into the game, resume key | account | nothing after "Back to sign-in" or another account's sign-in (1832); the server ends the key (1837) |
| Chat with whispers | character | nothing (1831) |
| Half-written letter | character | nothing (1834) |
| Invite code | account | nothing after "Back to sign-in" |
| Half-made character's answers | account | nothing; offered to the same account for one day |
| Progress not yet sent to the server | character | nothing shown; it holds game facts, no chat |
| Friends, blocks, trades, invitations, the page's own log | the open page only | gone with the page |
| Map notes | character, on the server | nothing |
| Cookie for the game's files (`omw_mw`) | browser | the game's files for up to a day, nothing of the account |
| Screenshots | a download | the file is on the computer |
| Single player's saves, mods, chosen folder | computer | everything; meant so |
| Graphics, chat, touch, revive and key settings | computer | the same settings |
| Downloaded game files | computer | the server still asks for ownership before it serves its copy |
| Last run's record (area, frame rate, memory) | computer, 7 days | not shown; goes to the server log with a random number, no account |
| The engine's script store | computer | on a player's side only session numbers |

For the tab (sessionStorage): `opentes3-mp-session`, `opentes3:bootfrag`, `:resume`, `:chatlog`, `:letter`, `:invite`, `:prov`,
`:switchAt`. For the browser (localStorage): `opentes3:creation`, `opentes3:outbox:<character>`,
`opentes3-mp-intro:<character>`, `opentes3-mp-tour:<character>`, `opentes3.run.*`, `opentes3.sp.*`, `opentes3.chatHidden`,
`opentes3.plates`, `opentes3.reviveMode`, `opentes3.touch`. Rows with a finding number have been run; the others are read from the code.
