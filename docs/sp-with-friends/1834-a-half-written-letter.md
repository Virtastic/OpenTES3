# 1834: a letter half written was gone after a reload

- **Where:** `play/index.html`, Social, Mail.
- **What:** a letter (up to 1,000 characters) lived in the page only. F5, the reload after a long break in the connection
  (finding 1718), the reload into a new release and Exit took it.
- **How to reproduce:** write half a letter, press F5.
- **Who:** whoever writes a letter while the connection goes or the server is updated. **Severity:** low.
- **Fix (OT3-2965):** the words (to, subject, text) are kept in the tab for this account and character, over a reload and Exit,
  until the letter is sent. Gold and things are not: the pack may be another by then, so they are put in again. Another
  character finds an empty form; "Back to sign-in" takes the letter (finding 1832).
- **Proof:** `chatreplaytwice.test.ts`; written, reloaded and looked at with a second character in Chromium and Firefox,
  the page without its engine.
- **Ships with:** the page (engine image). The live build 8093645c has it.
