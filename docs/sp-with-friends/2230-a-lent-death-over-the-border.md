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

## Second part: the same person killed twice, in two cells

- **What:** three friends in a party. The first kills somebody at their home while you only look on: you see the body for as long as you stay. Then the
  third, whose quest needs them too, lures the one who stands there again over the border and kills them beside you. The server remembered one such death
  per person, and the second took the place of the first:
  - what your own quest had done to them at home was lost, as in the first part;
  - had you struck the second time, they were alive again at home for you, their killer;
  - was the first cell not their home either, they stayed dead for you in that cell for good, though you had struck neither time.
- **How it comes about:** who is drawn into a private fight is asked of the cell the fight is in. There the person was alive for you; dead only at home.
  A stranger's kill does not bring it about: whoever is dead for you at home is not present for you in it. By reading.
- **Fix (OT3-3314):** the loan remembers every cell with such a death (`also` in `respawnDue`), and they all end together, when you are near none of them.
  What your own quest had done at home comes back as in the first part. Did you strike the second time, that death is yours and stays, at home too.
- **Proof:** six tests in `server/test/lentdeath1956.test.ts` on the real server with made-up tables, five of them red before (with nothing to lose at home there was nothing wrong). Your own quest with them still has its end, played there
  too: you leave the party (in it you see the leader's world, finding 680), find them at home, and that death stays. Not played on the retail tables or in
  a browser.
- **From its reading:** somebody who respawns (the vampires a clan war counts, finding 985), killed by you in the open world of everybody while such a death
  still ran, was first noted as dead for good at home and then for 72 hours. Now only the second. Red before in `clanwar-reset.test.ts`, on the real server.
