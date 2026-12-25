# 1831: after Exit the next character, or the next account in the same tab, found the last one's chat

- **Where:** `play/index.html`: the chat lines kept in the tab's storage for a reload (`opentes3:chatlog`).
- **What:** Exit clears them, and as the page went away it wrote them again. Whoever played next in that tab had the last
  200 lines of the one before in the chat: whispers, party chat. Another character of the same player answered in the
  wrong voice; another account (a shared computer, or "Back to sign-in" since finding 1712) read what was not theirs.
- **How to reproduce:** get a whisper, Exit, choose another character or sign in with another account.
- **Who:** everybody with two characters; people who share a computer. **Severity:** high (private words shown to
  somebody else).
- **Root cause:** the lines did not say whose they are, and the writer at the end of the page did not know of the Exit.
- **Fix (OT3-2950):** they are kept with the account and the character and shown only to these; after Exit nothing is
  written. A reload keeps the chat as before. Lines kept by the page before this one do not say whose they are and are
  dropped once; the server sends its last public lines again anyway.
- **Proof:** `chatreplaytwice.test.ts`; in Chromium and Firefox with a stand-in server, the page without its engine: a
  whisper, Exit, the second character: there before, gone now.
- **In a game run:** s2147 has a beat: a line stands in the chat, Exit, and the tab holds nothing of it: passed in the harness on 2026-12-23 (build 65b8c54f, WebGPU, first attempt).
- **Ships with:** the page (engine image). The live build 8093645c has it.
