# 1944: a long word in a letter pushed the window sideways

- **Where:** `play/index.html`, Social, Mail.
- **What:** the text of a letter did not break inside a word, so a link or a row of letters made the whole tab scroll sideways
  and ran out of its frame. The head line (sender and subject, up to 64 letters) was cut with dots, and the subject stands
  nowhere else.
- **How to reproduce:** send a letter with a long link and a subject of 64 letters.
- **Who:** who gets such a letter. **Severity:** low.
- **Fix (OT3-3002):** long words break, and the head line takes as many lines as it needs.
- **Proof:** `pagewindows1940.test.ts`; seen in Chromium at 911x422: nothing scrolls sideways.
- **Ships with:** the page (engine image). The live build 8093645c has it.
