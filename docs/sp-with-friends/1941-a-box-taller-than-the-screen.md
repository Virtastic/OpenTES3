# 1941: a message box taller than the screen lost its buttons

- **Where:** `play/index.html`, `#omw-ask`, `#omw-uname`, `#omw-tour`, `.omw-modal`.
- **What:** these boxes are centred and did not scroll, so what did not fit was cut at the top and at the bottom. "Accept
  this trade?" lists everything both sides give: with 8 things against 9 Cancel and Accept lost their lower third at 911x422 (1366x768 at
  150 %) and all but a strip of 8 px at 853x390 (1280x720 at 150 %); each more thing pushes them further out. A long reason for a ban or a kick did the same to "Back to your characters".
- **How to reproduce:** at 150 % trade eight things for nine and press Accept trade.
- **Who:** players with a scaled or small screen. Enter and Escape still answered a confirmation. **Severity:** medium.
- **Fix (OT3-2999):** the boxes scroll from their top. In a confirmation only the text scrolls (wheel, arrows, Page Up and
  Down), so its buttons are always in view.
- **Proof:** `pagewindows1940.test.ts`; measured in Chromium, every button can be reached: the confirmation at 911x422,
  a 500-letter reason at 911x422, 1024x468 and 853x390, the handle picker at 911x422 and 853x390. In English: there are no
  German or French texts yet (`server/src/l10n/de.json` and `fr.json` are empty).
- **Ships with:** the page (engine image). The live build 8093645c has it.
