# 320: a letter carried bidi overrides, zero-width and C1 controls to the recipient

- **Where:** `server/src/core/mail.ts` `parseDraft` (MailSend, OT3-650).
- **What:** a letter's subject and body only lost C0 controls (line feed and tab kept). A subject
  could hold a newline, and both could hold U+202E/U+2066-2069 (reverse or isolate text), zero-width
  spaces and C1 controls: what OT3-278 strips from chat because it fakes a second line or another
  sender, or turns text around, on someone else's screen.
- **Reproduce:** MailSend with subject `"gift\nFrom: Staff ‮exe.lol"`; the recipient's mailbox
  showed it as typed.
- **Who:** any recipient of a letter. **Severity:** medium (one player's text misleads another's UI).
- **Root cause:** mail had its own, older strip list instead of the chat rule.
- **Fix:** subject through `sanitizeChatText` (one line, max 64), body line by line through it
  (line breaks kept). OT3-1744.
- **Proof:** `server/test/mail.test.ts` "parseDraft: bidi overrides ..." (failed before the fix).
  Server only: no engine rebake, peer image rebuild for deploy.
