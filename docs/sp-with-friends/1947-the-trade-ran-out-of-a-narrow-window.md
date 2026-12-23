# 1947: the trade ran out of a narrow window

- **Where:** `play/index.html`, the trade in Social and the rows of Social > Settings.
- **What:** the two sides of a trade stood in two columns, each as wide as its longest word needs. In a game window 561 to 800 px
  wide the tab was 2 to 227 px wider than its window: what the other player gives was cut, and had to be scrolled to sideways.
  The renderer choice in Settings ran out by 27 to 177 px at 561 to 720 px.
- **How to reproduce:** put the game in half of a 1366 px screen (683 px) and open a trade.
- **Who:** a game window beside another one, small tablets. **Severity:** low.
- **Fix (OT3-3066):** the two sides stand one below the other where both do not fit, and a row of Settings breaks. The number
  fields keep their size beside a long item name.
- **Proof:** `pagewindows1940.test.ts`; measured in Chromium at nine widths from 560 to 911 px, four tabs: nothing is wider than
  the window. Without the game.
- **Ships with:** the page (engine image). The live build 8093645c has it.
