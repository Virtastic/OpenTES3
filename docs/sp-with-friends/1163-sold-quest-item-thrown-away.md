# 1163: a quest item sold by mistake was thrown away by the merchant a day or two later

- **Where:** `server/src/core/worldstate.ts` (`expireSoldStock`'s keep list), `tools/quest-items.mjs` (`handedOut`),
  `tools/gen-content-table.mjs`, `core/content-table.ts`.
- **What:** Caius's package, the Morag Tong's writs, Trueflame's pieces, letters to carry: 65 items a line or a script puts
  into the pack, with no other copy anywhere. They can be sold like any other thing. The merchant clears out what players
  sold in after one to two game days (48 to 96 minutes), and then the item was nowhere and its giver does not hand out another.
- **In the original** a merchant keeps what was sold to them for good: it can always be bought back.
- **How to reproduce:** sell a writ, come back three game days later. The writ is gone.
- **Who:** everybody, alone too. **Severity:** medium: rare, and it ends a quest. Not looked for in the live log.
- **Fix (OT3-2554):** the content table lists these items, and the clear-out leaves them. They are not bound by this: whether
  they should be is the maintainer's question (OT3-2360, branch ot3-fan-b3-bind64, whose rule this uses).
- **Limits:** another player can buy the item first. An item already cleared away stays lost.
- **Proof:** `soldkept1163.test.ts`, on the wire; failed before. Not played.
- **Needs:** a peer image build (server and tables). No engine rebake.
