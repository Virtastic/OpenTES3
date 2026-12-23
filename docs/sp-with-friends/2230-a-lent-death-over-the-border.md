# 2230: a death lent over the border lost what the friend's own quest had done at home

- **Where:** `loan` and `sweep` in `server/src/phase/respawndead.ts`; `deadAtHome` in `server/src/server.ts`.
- **What:** the part [1956](1956-a-lent-death-took-the-friends-own-quest-with-it.md) left open. You lure somebody over the border of their outdoor cell, or out
  of their house, and kill them there in a private fight. A friend beside you strikes no blow and sees the body for as long as they stay. A death away
  from home is a death at home too (finding 1468), so the friend's record at home became `dead` for that time, and was cleared afterwards:
  - whom the friend's own quest had moved stood where they were at first, and a thing given to or taken from them was undone;
  - somebody the friend had killed at home long ago was alive there again.
- **Who:** a friend or stranger who stands by, only when the fight ends in another cell. **Severity:** medium: rare, but for good.
- **Since when:** with findings 1180 and 1468, not in the live build.
- **Fix (OT3-3314):** the loan remembers the record at home as well (`home` in `respawnDue`) and puts it back when the lent death ends. An earlier death at home that
  would have passed by itself (finding 497) is not brought back. An older server reads the same file and leaves `home` alone.
- **Proof:** three tests in `server/test/lentdeath1956.test.ts` on the real server with made-up tables (moved, given a thing, killed at home before): red before the fix,
  green with it, with 141 neighbours (1956, 1468, 1180, 942, private fights). Not played on the retail tables or in a browser.
- **Ships with:** a peer image build (server only). No engine rebake.
