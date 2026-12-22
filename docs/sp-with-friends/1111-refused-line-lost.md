# 1111: a chat line the server did not deliver was gone from the field

- **Where:** the chat field in `play/index.html` (`sendChat`), `server/src/core/chat.ts` (every refusal).
- **What:** the field is emptied when Enter is pressed. A line on World or Global that came too soon, a whisper to a
  mistyped name, a party line without a party and a guild line after an expulsion are answered with the reason, and the
  words are lost: "wait 52 seconds", then type it all again.
- **How to reproduce:** two Global lines in a row; or a whisper to a name with a typing mistake.
- **Who:** everybody who chats. **Severity:** low.
- **Root cause:** the page has no way to know that a line was refused, or which.
- **Fix (OT3-2291):** the refusal brings the line back, and the page puts it in the field if nothing was typed since. It is
  not sent again by itself. The whisper name stays in its own field, so only the mistake has to be corrected.
- **Proof:** `chatrefused.test.ts` (both failing before), the Lua runner (1 check). Not seen in a browser yet: s2083.
- **Ships with:** the server image, an engine rebake and the page. Any one of them older: as before.
