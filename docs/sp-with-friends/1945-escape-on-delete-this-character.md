# 1945: Escape did not close "Delete this character?"

- **Where:** `play/launcher.html`, `confirmDelete`.
- **What:** the notice, the saves and the error box close with Escape and with a click beside them; the one box that deletes
  something for good had neither, only its Cancel button.
- **How to reproduce:** the bin beside a character, then Escape.
- **Who:** everybody. **Severity:** low (Cancel worked and has the focus).
- **Fix (OT3-3003):** both close it, and nothing is deleted.
- **Proof:** `pagewindows1940.test.ts` runs the page's own function.
- **Ships with:** the page (engine image). The live build 8093645c has it.
