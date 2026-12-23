# 1948: buttons too small for a finger

- **Where:** `play/index.html`, Social, the first steps, the open chat.
- **What:** on a touch screen the chat's x is 44 px (OT3-971), but Social's was 30, that of the first steps 28; the channel tabs
  and the number fields of a trade or a letter were 22 px high.
- **How to reproduce:** open Social on a laptop with a touch screen and close it with a finger.
- **Who:** laptops with a touch screen; tablets, which the page lets in only with `?touchok`. **Severity:** low.
- **Fix (OT3-3067):** with a touch screen both x are 44 px, fields 36 px, the channel tabs 36 px when the page is at least 500 px
  high (on a lower one three lines of them would leave the chat two lines of text). Without a touch screen nothing changes.
- **Proof:** `pagewindows1940.test.ts`; measured with real touches in Chromium at five sizes: chat, the four tabs of Social, the
  trade's question and every x open and close by finger, and a stick held as the chat opens is let go. Without the game.
- **Not covered:** the keyboard on the screen, which may lie over the chat's field; Chromium on a desktop has none.
- **Ships with:** the page (engine image). The live build 8093645c has it.
