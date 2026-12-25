# 1940: the open chat ran off the screen

- **Where:** `play/index.html`, `#omw-chat.active`.
- **What:** the open chat's list of lines was always 250 px high. On a 1366x768 laptop at 150 % the page has 911x422 px: the
  chat began 118 px above the screen, at 125 % 34 px, and the oldest lines could not be scrolled into view. The channel tabs
  stood in one row that never broke: with a party, a fellowship and two to four guilds the last ones were outside the screen, on every
  size, also at 1366x768 without scaling.
- **How to reproduce:** join four factions, set Windows to 150 %, press Enter.
- **Who:** laptops with a scaled display (tops of the chat); every member of several factions (tabs). **Severity:** medium.
- **Fix (OT3-2998):** the open chat is never higher than the screen above the HUD, its list gives way and scrolls; the tabs
  take a second or third line; a long guild name in front of the field is cut with dots.
- **Proof:** `pagewindows1940.test.ts`; measured in Chromium at six sizes with nine channels: the first line, all tabs, the
  field and the x are on the screen in every one.
- **Ships with:** the page (engine image). The live build 8093645c has it.
