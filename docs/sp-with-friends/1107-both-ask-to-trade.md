# 1107: two friends who both press Trade were asked by each other, and one was told somebody is busy

- **Where:** `server/src/core/trade.ts` (`request`).
- **What:** two friends agree to trade and both press Trade. Each got the other's question. The first to press Accept opened
  the trade; the second read "One of you is busy (already trading, fighting, down or in a menu). Try again in a moment."
  over a trade that was open. If each waited for the other to accept, both questions ran out after 30 seconds.
- **How to reproduce:** two accounts side by side; both press Trade on the other's row within 30 seconds.
- **Who:** anybody who arranges a trade by voice or chat. **Severity:** low.
- **Root cause:** asking back counted as a second question. A duel already takes a challenge back as a yes.
- **Fix (OT3-2221):** asking somebody whose own question still stands opens the trade. Every refusal (too far, fighting, in a
  menu, blocked) is checked before, as for any question.
- **Proof:** `trade.test.ts` (the 1107 test, failing before). In a browser: s2082, passed on `65b8c54f`, 24 December, 10:51 UTC.
- **Ships with:** the server image.
