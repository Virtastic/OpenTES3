# 566: what a quest handed an NPC did not go with them to the place it sent them to

- **Where:** `server/src/phase/variants.ts` `withPeerVariants`; `server/src/core/worldstate.ts` `seedVariantCorpse`, `containerOpen`;
  `server.ts` `relocatedDeath`.
- **What:** finding 760 keeps a gift when the NPC is then moved to another cell, and says the sim peer's copy there carries it. It did
  not: only a copy in the NPC's own cell was given it. An NPC who is handed a sword and then sent to the arena (Varus Vatinius)
  fought there without it, and it was not on the body afterwards. The player's own screen did show it on them while they lived.
- **How to reproduce:** hand an NPC an item by a quest, let the quest move them to another cell, fight them there, search the body.
- **Who:** every player at such a quest, alone or with friends.
- **Severity:** medium: the fight is easier than it should be, and an item the player handed over and should win back is lost.
- **Fix:** the copy in the other cell is told the gift like the one at home. The shared list of what the NPC holds is kept without it, or
  it would be counted twice while they live and be found by every other character. On the body each killer finds what their own quest
  handed over, once.
- **Left:** if somebody opened the living NPC's goods with a purse before the fight (picking a pocket there), the body's list is the
  shop's one, which has no share of one's own: the gift is not on it then. As before.
- **Proof:** `server/test/relocatedcorpse.test.ts`, last test: the copy's row, one sword while alive, one on the body, gone once taken, and
  a second character who handed over nothing finds none. It failed before the fix at the first of these. Not played. Peer image
  rebuild (server only).
- **Ticket:** OT3-2293.
